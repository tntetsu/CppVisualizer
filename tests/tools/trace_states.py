# trace_states.py — 本物の C（gcc + gdb）で、行ごとのローカル変数の状態を取り出す（tests/line-state.test.js が使う）
#
#   gdb -batch -nx -x tests/tools/trace_states.py --args ./a.out
#   （環境変数 TRACE_SRC にソースのファイル名、TRACE_STDIN に入力のファイル、TRACE_OUT に出力の JSON のファイル）
#
# JavaVisualizer の tests/tools/TraceStates.java（JDI）に当たる。main から `step` で 1 行ずつ進め、
# 止まるたびに、いまのフレームのローカル変数（引数を含む）を読み、前回から変わったものを「関数名:変数名=値」として記録する。
#
# 値の書き方（tests/tools/state-changes.js と同じ）：
#   整数・char・bool … 10 進の整数
#   double・float   … %.17g
#   ポインタ        … NULL / <ptr>（アドレスは本物と比べない）
#   配列            … [1, 2, 3]
#   構造体          … {x=1, y=2}（宣言の順）
#   未初期化        … ?（コンパイルに -ftrivial-auto-var-init=pattern を付け、MALLOC_PERTURB_=1 で実行すると、
#                      値を入れていない場所はすべて 0xFE の並びになる。それを ? と読む）
#
# 見える変数：そのフレームで、宣言の行をすでに通った変数（早い return で宣言を飛ばした変数は見えない）。
# 宣言の行がいまの行と同じ変数（for (int i = 0; …) の i）は、その行の最初の命令（宣言の初期化）より後で
# 止まったときだけ（for の i++ の所）。最初の命令で止まったときは、まだ宣言を実行していない（前の周の値が残っていることがある）。
#
# この環境の libc には行の情報があり、step で printf・malloc の中に入る。main.c の外で止まったら finish で戻り、
# 戻った所が行の途中なら記録せずに次の行へ進める（エンジンの組み込みの関数はフレームを作らない）。
# ライブラリの中から呼ばれるユーザーの関数（qsort・bsearch の比べ方の関数。Phase 6a）は、finish では飛ばしてしまうので、
# 値として使われる関数（ソースで後ろに「(」の付かない名前）にブレークポイントを置き、そこで止まったら新しい呼び出しとして数える
# （同じ所から続けて呼ばれるので、戻り先では見分けられない）。
import gdb
import json
import os
import re

SRC = os.path.basename(os.environ['TRACE_SRC'])
STDIN = os.environ.get('TRACE_STDIN', '/dev/null')
OUT = os.environ['TRACE_OUT']

gdb.execute('set pagination off')
gdb.execute('set confirm off')
gdb.execute('set debuginfod enabled off')
gdb.execute('set print elements 0')
gdb.execute('set environment MALLOC_PERTURB_=1')

changes = []
error = None


def is_pattern(v):
    """値のバイトがすべて 0xFE（未初期化）か"""
    t = v.type.strip_typedefs()
    size = t.sizeof
    try:
        data = bytes(gdb.selected_inferior().read_memory(v.address, size)) if v.address is not None else None
    except gdb.MemoryError:
        return False
    return data is not None and size > 0 and all(b == 0xFE for b in data)


STD_EXCEPTIONS = {f'std::{n}' for n in ('exception', 'logic_error', 'runtime_error', 'out_of_range', 'invalid_argument', 'length_error',
                                         'domain_error', 'overflow_error', 'underflow_error', 'range_error',
                                         'system_error', 'future_error')}   # 段階 2（ADR-048 の追記）


def containers():
    """いまのフレームと呼び出し元のフレームの変数（引数を含む）の vector・string・map・set（参照は先をたどる）。イテレーターの位置を求めるのに使う"""
    out = []
    try:
        frame = gdb.selected_frame()
    except RuntimeError:
        return out
    while frame is not None:
        try:
            block = frame.block()
        except RuntimeError:
            block = None
        while block is not None and not block.is_global:
            for sym in block:
                if not (sym.is_variable or sym.is_argument):
                    continue
                try:
                    x = sym.value(frame)
                    if x.type.strip_typedefs().code in (gdb.TYPE_CODE_REF, gdb.TYPE_CODE_RVALUE_REF):
                        x = x.referenced_value()
                    n = str(x.type.strip_typedefs().unqualified())
                    if re.match(r'std::(vector|deque|__cxx11::basic_string|map|set|multiset|unordered_map|unordered_set)<', n):
                        out.append(x)
                except (gdb.error, gdb.MemoryError, RuntimeError):
                    pass
            block = block.superblock
        frame = frame.older()
    return out


def iter_repr(v):
    """イテレーター（ADR-038）：いまのフレームのコンテナの何番目を指すか（<it+2>。end() は要素の数）。見つからなければ <it>（map・set は消された要素として <it?>）"""
    n = str(v.type.strip_typedefs().unqualified())
    try:
        if n.startswith('__gnu_cxx::__normal_iterator<'):
            cur = int(v['_M_current'])
            for c in containers():
                cn = str(c.type.strip_typedefs().unqualified())
                try:   # 範囲 for の隠れた参照（__for_range）は、初期化の前はでたらめな所を指す。読めないコンテナは飛ばす（ADR-045）
                    if cn.startswith('std::vector<'):
                        start, finish = c['_M_impl']['_M_start'], c['_M_impl']['_M_finish']
                        size = start.dereference().type.sizeof or 1
                        if int(start) <= cur <= int(finish) and int(start) != 0:
                            return '<it+%d>' % ((cur - int(start)) // size)
                    elif cn.startswith('std::__cxx11::basic_string<'):
                        p = int(c['_M_dataplus']['_M_p'])
                        if p <= cur <= p + int(c['_M_string_length']):
                            return '<it+%d>' % (cur - p)
                except (gdb.error, gdb.MemoryError):
                    continue
            return '<it>'
        if n.startswith('std::_Deque_iterator<'):   # deque（ADR-043）：先頭からの距離（libstdc++ の operator- と同じ式）
            for c in containers():
                cn = str(c.type.strip_typedefs().unqualified())
                if not cn.startswith('std::deque<') or is_pattern(c):
                    continue
                try:   # 読めないコンテナ（初期化の前の __for_range）は飛ばす（ADR-045）
                    st, fin = c['_M_impl']['_M_start'], c['_M_impl']['_M_finish']
                    k = deque_distance(v, st)
                    if k is not None and 0 <= k <= deque_distance(fin, st):
                        return '<it+%d>' % k
                except (gdb.error, gdb.MemoryError):
                    continue
            return '<it>'
        if n.startswith('std::__detail::_Node_'):   # unordered_map・unordered_set（ADR-040）：要素のつながりを先頭からたどる
            cur = int(v['_M_cur'])
            for c in containers():
                cn = str(c.type.strip_typedefs().unqualified())
                if not re.match(r'std::unordered_(map|set)<', cn):
                    continue
                h = c['_M_h']
                if cur == 0 or is_pattern(c):   # まだ作っていないコンテナ（0xFE の並び）はたどらない
                    continue
                x, i = h['_M_before_begin']['_M_nxt'], 0
                while int(x) != 0 and i <= int(h['_M_element_count']):
                    if int(x) == cur:
                        return '<it+%d>' % i
                    x, i = x['_M_nxt'], i + 1
            if cur == 0:   # end()：つながりの終わり（null）で、どのコンテナのものかは見分けられないので <it+end>（エンジンも同じに書く）
                return '<it+end>'
            return '<it?>'
        node = int(v['_M_node'])
        for c in containers():
            cn = str(c.type.strip_typedefs().unqualified())
            if not re.match(r'std::(map|set|multiset)<', cn):
                continue
            # 範囲 for の隠れた参照（__for_range）は、初期化の前はでたらめな所を指す。読めないコンテナは飛ばす（ADR-044）
            try:
                i = tree_index(c, node)
            except (gdb.error, gdb.MemoryError):
                continue
            if i is not None:
                return '<it+%d>' % i
        return '<it?>'   # どの木にもない＝消された要素を指す（エンジンも <it?>）
    except (gdb.error, gdb.MemoryError):
        return '<it>'


def tree_index(c, node):
    """map・set の木 c で、node が中順の何番目か（ヘッダーなら要素の数。木にないなら None）"""
    header = c['_M_t']['_M_impl']['_M_header']
    count = int(c['_M_t']['_M_impl']['_M_node_count'])
    if count > 1_000_000:   # でたらめな所を読んだ（初期化の前の参照）。たどらない
        return None
    if int(header.address) == node:
        return count
    x, i = header['_M_left'], 0   # 中順の最初（いちばん左）から _Rb_tree_increment で進める
    for _ in range(count):
        if int(x) == node:
            return i
        if int(x['_M_right']) != 0:
            x = x['_M_right']
            while int(x['_M_left']) != 0:
                x = x['_M_left']
        else:
            y = x['_M_parent']
            while int(x) == int(y['_M_right']):
                x, y = y, y['_M_parent']
            if int(x['_M_right']) != int(y):
                x = y
        i += 1
    return None


def deque_distance(x, y):
    """deque のイテレーター x - y（libstdc++ の _Deque_iterator の operator-。ADR-043）"""
    try:
        es = x['_M_cur'].dereference().type.sizeof or 1
        buf = 512 // es if es < 512 else 1
        xn, yn = int(x['_M_node']), int(y['_M_node'])
        if xn == 0 or yn == 0:
            return None
        nodes = (xn - yn) // 8
        return buf * (nodes - 1) + (int(x['_M_cur']) - int(x['_M_first'])) // es + (int(y['_M_last']) - int(y['_M_cur'])) // es
    except (gdb.error, gdb.MemoryError):
        return None


def srepr(v, depth=0):
    t = v.type.strip_typedefs()
    code = t.code
    if code in (gdb.TYPE_CODE_REF, gdb.TYPE_CODE_RVALUE_REF):   # C++ の参照：参照先の値（ADR-009）。構造化束縛の宣言で pair を分けた名前は && の参照（ADR-035）
        return srepr(v.referenced_value(), depth)
    if code == gdb.TYPE_CODE_STRUCT and re.match(r'(__gnu_cxx::__normal_iterator|std::_Rb_tree_(const_)?iterator|std::__detail::_Node_(const_)?iterator|std::_Deque_iterator)<', str(t.unqualified())):   # イテレーター（ADR-038。unordered は ADR-040）
        return '?' if is_pattern(v) else iter_repr(v)
    if code == gdb.TYPE_CODE_STRUCT and str(t.unqualified()).startswith('std::vector<'):   # std::vector：要素を [1, 2]（ADR-009 の追記 5c）
        if is_pattern(v):
            return '?'
        try:
            start = v['_M_impl']['_M_start']
            n = int(v['_M_impl']['_M_finish'] - start)
            if n < 0 or n > 1 << 16:
                return '?'
            return '[' + ', '.join(srepr((start + i).dereference(), depth + 1) for i in range(n)) + ']'
        except gdb.error:
            return '?'
    if code == gdb.TYPE_CODE_STRUCT and re.match(r'std::(queue|stack|priority_queue|set|multiset|unordered_set|deque)<', str(t.unqualified())):   # queue など（deque は ADR-043）（unordered_set は ADR-040）：要素を [1, 2]（ADR-034。libstdc++ の表示の仕組みで読む）
        if is_pattern(v):
            return '?'
        try:
            pp = gdb.default_visualizer(v)
            return '[' + ', '.join(srepr(x, depth + 1) for _, x in pp.children()) + ']'
        except (gdb.error, AttributeError, gdb.MemoryError):
            return '?'
    if code == gdb.TYPE_CODE_STRUCT and re.match(r'std::(unique|shared|weak)_ptr<', str(t.unqualified())):   # スマートポインタ（ADR-046）：指す先のアドレスを、ポインタと同じく NULL か <ptr>
        if is_pattern(v):
            return '?'
        try:
            pp = gdb.default_visualizer(v)
            ptr = [x for _, x in pp.children()][0]
            return 'NULL' if int(ptr) == 0 else '<ptr>'
        except (gdb.error, AttributeError, IndexError, gdb.MemoryError):
            return '?'
    if code == gdb.TYPE_CODE_STRUCT and str(t.unqualified()).startswith('std::atomic<'):   # atomic<int>（ADR-048）：中の値（libstdc++ の _M_i）
        if is_pattern(v):
            return '?'
        return srepr(atomic_value(v), depth)
    if code == gdb.TYPE_CODE_STRUCT and re.match(r'std::(__cxx11::)?(basic_)?[io]?(string)?stream', str(t.unqualified())):   # ostream &os（Phase 7c）
        return '<stream>'
    if code == gdb.TYPE_CODE_STRUCT and str(t.unqualified()) in STD_EXCEPTIONS:   # 標準の例外：中身は比べない
        return '<exception>'
    if code == gdb.TYPE_CODE_STRUCT and re.match(r'std::(unordered_)?map<', str(t.unqualified())):   # std::map（unordered_map は ADR-040）：{キー: 値, …}（libstdc++ の表示の仕組みで読む）
        if is_pattern(v):
            return '?'
        try:
            pp = gdb.default_visualizer(v)
            kids = [x for _, x in pp.children()]
            return '{' + ', '.join(f'{srepr(kids[i], depth + 1)}: {srepr(kids[i + 1], depth + 1)}' for i in range(0, len(kids), 2)) + '}'
        except (gdb.error, AttributeError, gdb.MemoryError):
            return '?'
    if code == gdb.TYPE_CODE_STRUCT and str(t.unqualified()).startswith('std::__cxx11::basic_string<'):   # std::string：中身を "…"（ADR-009 の追記 5a）
        # まだ作っていない string（宣言の行の途中など）は、長さ・中身が 0xFE の並び：? と読む
        if is_pattern(v):
            return '?'
        try:
            n = int(v['_M_string_length'])
            if n > 1 << 20:
                return '?'
            data = bytes(gdb.selected_inferior().read_memory(v['_M_dataplus']['_M_p'], n)) if n > 0 else b''
        except gdb.MemoryError:
            return '?'
        return json.dumps(data.decode('utf-8', 'replace'), ensure_ascii=False)
    if code == gdb.TYPE_CODE_ARRAY:
        if depth >= 3:
            return '[…]'
        lo, hi = t.range()
        return '[' + ', '.join(srepr(v[i], depth + 1) for i in range(lo, hi + 1)) + ']'
    if code == gdb.TYPE_CODE_STRUCT:
        if depth >= 3:
            return '{…}'
        return '{' + ', '.join(f'{n}={srepr(x, depth + 1)}' for n, x in flat_fields(v)) + '}'
    if is_pattern(v):
        return '?'
    if code == gdb.TYPE_CODE_PTR:
        return 'NULL' if int(v) == 0 else '<ptr>'
    if code == gdb.TYPE_CODE_FLT:
        return '%.17g' % float(v)
    if code in (gdb.TYPE_CODE_INT, gdb.TYPE_CODE_CHAR, gdb.TYPE_CODE_BOOL, gdb.TYPE_CODE_ENUM):
        return str(int(v))
    return str(v)


def atomic_value(v):
    """std::atomic<T> の中の値（__atomic_base<T> の _M_i。atomic<bool> は _M_base の中）"""
    for f in v.type.strip_typedefs().fields():
        if f.name == '_M_i':
            return v['_M_i']
        if f.is_base_class or f.name == '_M_base':
            return atomic_value(v[f])
    raise gdb.error('atomic の値がない')


SYNC_TYPES = re.compile(r'std::(thread|mutex|lock_guard<|unique_lock<|scoped_lock<|condition_variable|future<|promise<|vector<std::thread|vector<std::future<)')
# C の pthread（段階 3）：typedef の名前で見分ける（pthread_t の中身は unsigned long、mutex・条件変数は共用体）
C_SYNC_TYPES = re.compile(r'^pthread_(t|mutex_t|cond_t)\b')


def flat_fields(v):
    """構造体のフィールドを、基底クラスのフィールドから順に平らに並べる（エンジンと同じ。継承。Phase 7）。
    仮想関数の表へのポインタ（_vptr.Animal）は、ソースに書いたものではないので外す"""
    out = []
    for f in v.type.strip_typedefs().fields():
        if f.is_base_class:
            out.extend(flat_fields(v[f]))
        elif f.name is not None and not f.name.startswith('_vptr') and hasattr(f, 'bitpos'):
            out.append((f.name, v[f.name]))
    return out


def fname(frame):
    """関数の名前（C++ では gdb が main()・show(int) と引数の型を付けるので、( から後ろを外す。ADR-009）。
    ラムダ式の本体（gdb は operator()(int) const と書く）は lambda（エンジンの側も lambda にそろえて比べる。Phase 6b）。
    関数オブジェクトの operator()（gdb は Desc::operator()(int, int) const と書く。ADR-014）は、( で切ると
    Desc::operator になるので、operator() までを名前にする"""
    name = frame.function().name
    if name.startswith('operator()'):
        return 'lambda'
    if '::operator()(' in name:
        return re.sub(r'\[abi:\w+\]', '', name.split('::operator()(')[0]) + '::operator()'
    # テンプレートの型引数の std::string（gdb は std::__cxx11::basic_string<char, …> と書く）は string（エンジン・画面の書き方。ADR-018）
    name = name.replace('std::__cxx11::basic_string<char, std::char_traits<char>, std::allocator<char> >', 'string').replace(' >', '>')
    name = re.sub(r'^(operator[^\s(]+) <', r'\1<', name)   # テンプレートの演算子：gdb の operator<< <int> は、エンジンの書き方 operator<<<int> に（XR-083）
    return re.sub(r'\[abi:\w+\]', '', name.split('(')[0])   # getOwner[abi:cxx11] → getOwner


def ret_addr(frame):
    """呼び出しの戻り先（呼んだ側のフレームの pc）。同じ関数の別の呼び出しを見分ける"""
    o = frame.older()
    return o.pc() if o is not None else None


def _class_lines():
    """クラスの頭の行（class Account {）。コンパイラが作った関数（書いていないデストラクタなど）の行になる"""
    try:
        with open(os.environ['TRACE_SRC'], encoding='utf-8') as f:
            return {i + 1 for i, l in enumerate(f) if re.match(r'\s*(class|struct)\s+\w+', l)}
    except OSError:
        return set()


CLASS_LINES = _class_lines() if SRC.endswith('.cpp') else set()


def is_user(f):
    """ソースに書いた関数のフレームか（C++ のコンパイラが作った関数は、ライブラリの関数と同じく中に入らない）"""
    sal = f.find_sal()
    # コンパイラが作るクロージャのデストラクタ（~<lambda>。文字列をキャプチャしたラムダ式）も、書いた関数ではない（Phase 6b）
    return (sal.symtab is not None and os.path.basename(sal.symtab.filename) == SRC and f.function() is not None
            and f.function().line not in CLASS_LINES and '<lambda' not in f.function().name)


def user_frames():
    """main.c の中のフレーム（内→外）"""
    out = []
    f = gdb.newest_frame()
    while f is not None:
        if is_user(f):
            out.append(f)
        f = f.older()
    return out


_line_start = {}


def function_of_pc(pc):
    """pc を含む関数（ブロックを外へたどる）"""
    b = gdb.block_for_pc(pc)
    while b is not None and b.function is None:
        b = b.superblock
    return b.function if b is not None else None


def line_start(line, frame=None):
    """その行の最初の命令のアドレス。テンプレートの実体（maxOf<int>・maxOf<double>）では同じ行が実体ごとに別の番地になるので、
    frame の関数の中のものを選ぶ（ADR-018。全体の最小を使うと、2 つ目の実体の宣言の行を通り済みと読んでいた）"""
    if line not in _line_start:
        try:
            sals = gdb.decode_line(f'{SRC}:{line}')[1]
            _line_start[line] = sorted(s.pc for s in sals)
        except gdb.error:
            _line_start[line] = []
    pcs = _line_start[line]
    if frame is not None:
        fn = frame.function()
        mine = [pc for pc in pcs if fn is not None and getattr(function_of_pc(pc), "name", None) == fn.name]
        if mine:
            return mine[0]
    return pcs[0] if pcs else None


def is_closure(t):
    """ラムダ式の値の型（gdb では名前のない構造体 struct {...}。キャプチャしたものはフィールド __base のように __ で始まる）"""
    t = t.strip_typedefs()
    return (SRC.endswith('.cpp') and t.code == gdb.TYPE_CODE_STRUCT and t.name is None and t.tag is None
            and all(f.name is not None and f.name.startswith('__') for f in t.fields()))


def visible_vars(frame, line, visited):
    """いまの行から見える変数（内側のブロックの同じ名前を優先）"""
    result = {}
    try:
        block = frame.block()
    except RuntimeError:
        return result
    while block is not None:
        for sym in block:
            if not (sym.is_variable or sym.is_argument) or sym.name in result:
                continue
            # 範囲 for のためにコンパイラが作る変数（__for_range・__for_begin・__for_end）は、ソースにない（ADR-009 の追記 5a）
            # ラムダ式のクロージャ（__closure。キャプチャした変数はこの中。エンジンの側も比べない。Phase 6b）
            if sym.name.startswith('__for_') or sym.name in ('__closure', '__PRETTY_FUNCTION__'):   # __PRETTY_FUNCTION__ は assert のマクロが使う関数の名前（ADR-051）
                continue
            # va_list（<stdarg.h>。中身は処理系の作り。エンジンの側も比べない。ADR-031）
            if str(sym.type) == 'va_list':
                continue
            # thread・mutex・lock_guard・unique_lock・vector<thread>（中身は処理系の作り。エンジンの側も比べない。ADR-048）
            if SYNC_TYPES.match(str(sym.type.strip_typedefs().unqualified())) or C_SYNC_TYPES.match(str(sym.type.unqualified())):
                continue
            # 関数の中の static の変数は、そのブロックの中ならいつも見える（宣言の行には命令がなく、プログラムの始まりに初期化済み）
            is_static = sym.is_variable and sym.addr_class == gdb.SYMBOL_LOC_STATIC
            if not sym.is_argument and not is_static and (sym.line != line and sym.line not in visited or sym.line == line and frame.pc() == line_start(line, frame)):
                continue
            try:
                val = sym.value(frame)
                if is_closure(val.type):
                    continue   # ラムダ式の値の変数（auto f = [](…){…};）は比べない（エンジンの側も比べない）
                text = srepr(val)
            except gdb.error:   # まだ読めない（関数の入口で準備の前の this・optimized out）：まだ見えない変数とする
                continue
            # 作りかけの std::string（宣言の行の途中で止まった。コンストラクタがまだ）：まだ見えない変数とする（ADR-009 の追記 5a）
            if text == '?' and any(n in str(val.type.strip_typedefs()) for n in ('basic_string', 'std::vector<', 'std::map<', 'std::queue<', 'std::stack<', 'std::priority_queue<', 'std::set<', 'std::multiset<', 'std::unordered_map<', 'std::unordered_set<', 'std::deque<')):
                continue
            # C++：宣言の行の途中で、まだコンストラクタが済んでいないオブジェクト（フィールドが 0xFE の並び）も、まだ見えない変数とする
            # （new の式の途中で止まった Account *c = new …; の c も同じ。値のない変数は、宣言が済むまで見えない変数とする）
            if SRC.endswith('.cpp') and sym.line == line and '?' in text:
                continue
            result[sym.name] = text
        if block.function is not None:
            break
        block = block.superblock
    return result


def value_functions():
    """値として使われる関数の名前（qsort(a, n, s, cmp) の cmp・f = add の add。呼び出しの「名前(」でない所に出る、ソースの関数）"""
    with open(os.environ['TRACE_SRC']) as fh:
        text = fh.read()
    text = re.sub(r'"(?:[^"\\\n]|\\.)*"|//[^\n]*', '', text)   # 文字列・注釈の中の名前は数えない
    out = []
    for name in sorted(set(re.findall(r'\b[A-Za-z_]\w*\b', text))):
        if name == 'main' or not re.search(r'\b' + name + r'\b(?!\s*\()', text):
            continue
        sym = gdb.lookup_global_symbol(name) or gdb.lookup_static_symbol(name)
        if sym is not None and sym.type is not None and sym.type.code == gdb.TYPE_CODE_FUNC and sym.symtab is not None \
                and os.path.basename(sym.symtab.filename) == SRC:
            out.append(name)
    return out


def lambda_body_lines():
    """ラムダ式の本体の最初の文の行（[…](…) -> 型 { の { のあとの、最初の空白でない文字の行）"""
    if not SRC.endswith('.cpp'):
        return []
    with open(os.environ['TRACE_SRC']) as fh:
        text = fh.read()
    out = []
    for m in re.finditer(r'\[[^\[\]]*\]\s*(\([^()]*\))?\s*(->\s*[\w:<>&*\s]+?)?\s*\{', text):
        if text[:m.start()].rstrip().endswith(('=', ',', '(', 'return')):   # 式の位置の [（配列の添字 a[i] { … } でない）
            rest = text[m.end():]
            k = len(rest) - len(rest.lstrip())
            out.append(text[:m.end() + k].count('\n') + 1)
    return out


def main():
    global error
    gdb.execute('break main', to_string=True)
    # 値として使われる関数のブレークポイント。ライブラリの中の finish がそこで止まったら、新しい呼び出しの印を立てる
    callback_bps = set()
    callback_names = set(value_functions()) | {'lambda'}
    for name in value_functions():
        try:
            callback_bps.add(gdb.Breakpoint(name, internal=True).number)
        except gdb.error:
            pass
    # 演算子の関数（operator< は比べ方の関数を渡さない sort の中から呼ばれる。Phase 7c）
    if SRC.endswith('.cpp'):
        before = {b.number for b in gdb.breakpoints()}
        try:
            gdb.execute(f'rbreak {SRC}:operator', to_string=True)
        except gdb.error:
            pass
        callback_bps.update(b.number for b in gdb.breakpoints() if b.number not in before)
    # ラムダ式の本体（sort などのライブラリの中から呼ばれる。Phase 6b）：gdb は本体の関数を名前で引けないので、本体の最初の行に置く
    for line in lambda_body_lines():
        try:
            callback_bps.add(gdb.Breakpoint(f'{SRC}:{line}', internal=True).number)
        except gdb.error:
            pass
    hit = {'callback': False}

    def on_stop(event):
        if isinstance(event, gdb.BreakpointEvent) and any(b.number in callback_bps for b in event.breakpoints):
            hit['callback'] = True
    gdb.events.stop.connect(on_stop)
    new_call = False
    if SRC.endswith('.cpp'):
        # C++ の例外：throw から finish で抜けようとしても戻らない。捕まえた所（__cxa_begin_catch）で止まるようにする
        gdb.execute('catch catch', to_string=True)
    gdb.execute(f'run < {STDIN}', to_string=True)
    stack = []      # [(関数名, callId)]（外→内）
    prev = {}       # callId → 前回のスナップショット
    lines_seen = {}  # callId → このフレームで止まった行の集合
    call_count = 0
    for _ in range(200000):
        try:
            frames = user_frames()
        except gdb.error:
            break
        if not frames or not is_user(gdb.newest_frame()):
            # ライブラリの中：呼んだ所へ戻り、次の行へ進める
            try:
                hit['callback'] = False
                gdb.execute('finish', to_string=True)
                f = gdb.newest_frame()
                # ライブラリから呼ばれた比べ方の関数の入口。戻り先がたまたま 1 行のラムダ式の行の先頭（main の側の
                # ブレークポイント）だったときは、呼んだ関数へ戻っただけなので数えない
                if hit['callback'] and is_user(f) and (fname(f) in callback_names or 'operator' in fname(f)):
                    new_call = True
                    continue
                sal = f.find_sal()
                # 行の途中に戻ったら次の行へ進める。行の始まりに戻ったら（呼び出しが行の最後だった）、そこで記録する
                if sal.symtab is not None and os.path.basename(sal.symtab.filename) == SRC and sal.pc != f.pc():
                    # C++：途中から次の行へ進める行も「通った行」（catch の行：例外を捕まえた所から本体へ。catch の引数が見える）
                    depth_now = len(user_frames())
                    if SRC.endswith('.cpp') and 0 < depth_now <= len(stack):
                        lines_seen.setdefault(stack[depth_now - 1][1], set()).add(sal.line)
                    gdb.execute('step', to_string=True)
                continue
            except (gdb.error, AttributeError):
                break
        depth = len(frames)
        if new_call:
            del stack[depth - 1:]   # 前の呼び出し（同じ深さ・同じ戻り先）と別の呼び出しにする
            new_call = False
        while len(stack) > depth:
            stack.pop()
        if len(stack) < depth:
            while len(stack) < depth:
                call_count += 1
                f = frames[depth - 1 - len(stack)]
                stack.append((fname(f), call_count, ret_addr(f)))
        elif stack and (stack[-1][0] != fname(frames[0]) or stack[-1][2] != ret_addr(frames[0])):
            # 同じ深さの別の呼び出し（名前が違う、または同じ関数でも戻り先が違う：ブロックの終わりで続けて呼ぶデストラクタなど）
            call_count += 1
            stack[-1] = (fname(frames[0]), call_count, ret_addr(frames[0]))
        fn, cid = stack[-1][0], stack[-1][1]
        line = frames[0].find_sal().line
        seen = lines_seen.setdefault(cid, set())
        cur = visible_vars(frames[0], line, seen)
        seen.add(line)
        old = prev.get(cid, {})
        for k in sorted(cur):
            if old.get(k) != cur[k]:
                changes.append(f'{fn}:{k}={cur[k]}')
        prev[cid] = {**old, **cur}   # 前に見えていて今は見えない変数も、最後の値を覚えておく
        try:
            gdb.execute('step', to_string=True)
        except gdb.error:
            break
        if not gdb.selected_inferior().pid:
            break


def uses_threads():
    with open(os.environ['TRACE_SRC']) as fh:
        src = fh.read()
        return any(f'#include <{h}>' in src for h in ('thread', 'future', 'condition_variable', 'pthread.h'))   # 段階 2・3 も


def main_threads():
    """スレッドを使うプログラム（ADR-048）：スレッドごとに、変数の状態の変化の列を取る。

    gdb は本物の順でスレッドを動かすので、エンジン（止まる所だけで切り替える）とは、スレッドをまたいだ順が違う。
    そこで、変化はスレッドごとに分けて記録し（「T番号|関数名:変数名=値」。番号は gdb の番号で、main が 1、あとは作った順）、
    スレッドごとの列を比べる。進め方は main() と同じく 1 行ずつ step（scheduler-locking step で、step の間は今のスレッドだけが動く）。
    ライブラリの中（join・lock・cout など）は finish の代わりに、戻り先にそのスレッドだけの一時的なブレークポイントを置いて
    continue する（止まっている間にほかのスレッドが動けるように。finish は待つ相手が動けないと返らない）。
    スレッドの関数・ラムダ式の本体にはブレークポイントがある（value_functions・lambda_body_lines）ので、新しいスレッドはそこで捕まる。
    """
    gdb.execute('break main', to_string=True)
    for name in value_functions():
        try:
            gdb.Breakpoint(name, internal=True)
        except gdb.error:
            pass
    for line in lambda_body_lines():
        try:
            gdb.Breakpoint(f'{SRC}:{line}', internal=True)
        except gdb.error:
            pass
    # C++ の例外（段階 2：join の system_error・get の future_error など）：ライブラリの中で投げられると、戻り先のブレークポイントに
    # 戻らない。main() と同じく、捕まえた所（__cxa_begin_catch）で止まり、そこから catch の本体へ戻る
    if SRC.endswith('.cpp'):   # C には例外がない（段階 3）
        gdb.execute('catch catch', to_string=True)
    gdb.execute(f'run < {STDIN}', to_string=True)
    gdb.execute('set scheduler-locking step', to_string=True)
    # 行の情報のない関数（libstdc++ の join・pthread の lock）も、step でまたがずに入口で止まる。またぐと、step の間は
    # 今のスレッドしか動けないので、待つ相手が終わらず返らない。入口で止まれば、上の continue でほかのスレッドも動ける
    gdb.execute('set step-mode on', to_string=True)
    state = {}   # gdb のスレッドの番号 → {'stack': [(名前, callId, 戻り先)], 'prev': {callId: 値}, 'lines': {callId: 行の集合}}
    call_count = 0
    resumed = False   # 直前に continue した（戻り先のブレークポイントで、行の途中に止まったかもしれない）
    for _ in range(200000):
        if not gdb.selected_inferior().pid:
            break
        th = gdb.selected_thread()
        if th is None:
            break
        st = state.setdefault(th.num, {'stack': [], 'prev': {}, 'lines': {}})
        try:
            frames = user_frames()
            newest = gdb.newest_frame()
        except gdb.error:
            break
        if not frames or not is_user(newest):
            if frames and frames[0].pc() == newest.pc():   # インライン展開された関数（allocator のコンストラクタなど）：戻り先が今の場所なので、step で抜ける
                try:
                    gdb.execute('step', to_string=True)
                except gdb.error:
                    break
                resumed = True
                continue
            if frames:   # 呼んだ所（いちばん内側のソースのフレーム）へ戻ったら止まる。このスレッドだけ
                bp = gdb.Breakpoint(f'*{frames[0].pc():#x}', internal=True, temporary=True)
                bp.thread = th.num
            try:
                gdb.execute('continue', to_string=True)
            except gdb.error:
                break
            resumed = True
            continue
        if resumed:
            resumed = False
            sal = newest.find_sal()
            if sal.pc != newest.pc():   # 行の途中に戻った：次の行へ進める（その行は「通った行」）
                depth_now = len(frames)
                if 0 < depth_now <= len(st['stack']):
                    st['lines'].setdefault(st['stack'][depth_now - 1][1], set()).add(sal.line)
                try:
                    gdb.execute('step', to_string=True)
                except gdb.error:
                    break
                continue
        stack = st['stack']
        depth = len(frames)
        while len(stack) > depth:
            stack.pop()
        if len(stack) < depth:
            while len(stack) < depth:
                call_count += 1
                f = frames[depth - 1 - len(stack)]
                stack.append((fname(f), call_count, ret_addr(f)))
        elif stack and (stack[-1][0] != fname(frames[0]) or stack[-1][2] != ret_addr(frames[0])):
            call_count += 1
            stack[-1] = (fname(frames[0]), call_count, ret_addr(frames[0]))
        fn, cid = stack[-1][0], stack[-1][1]
        line = frames[0].find_sal().line
        seen = st['lines'].setdefault(cid, set())
        cur = visible_vars(frames[0], line, seen)
        seen.add(line)
        old = st['prev'].get(cid, {})
        for k in sorted(cur):
            if old.get(k) != cur[k]:
                changes.append(f'T{th.num}|{fn}:{k}={cur[k]}')
        st['prev'][cid] = {**old, **cur}
        try:
            gdb.execute('step', to_string=True)
        except gdb.error:
            break


try:
    if uses_threads():
        main_threads()
    else:
        main()
except Exception as e:  # noqa
    error = f'{type(e).__name__}: {e}'

with open(OUT, 'w') as f:
    json.dump({'changes': changes, 'error': error}, f)
gdb.execute('kill', to_string=True) if gdb.selected_inferior().pid else None
