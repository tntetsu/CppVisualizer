/**
 * std-names.js — 本物の標準ライブラリにある関数の名前（ADR-030）
 *
 * エンジンにまだない関数をこの名前で呼んだら、「宣言されていません」でなく「まだ対応していません」と知らせる
 * （本物では使える名前なので、宣言されていないと言うと、学習者が自分の誤りだと思ってしまう）。
 * C は、使えるヘッダーの関数を gcc -std=c17 -aux-info から取り出したもの（tests/tools/library-limits.mjs の extract。
 * tests/library.test.js が、tests/library-limits.json の名前と同じことを確かめる）。
 * C++ は、<algorithm>・<numeric>・<string>・<utility>・<iterator> の主な関数（C++17。cppreference の一覧から写した）
 */

/** C の、使えるヘッダーの関数（ヘッダーごと） */
export const STD_C_FUNCTIONS = {
  'ctype.h': ['isalnum', 'isalpha', 'isblank', 'iscntrl', 'isdigit', 'isgraph', 'islower', 'isprint', 'ispunct', 'isspace', 'isupper', 'isxdigit', 'tolower', 'toupper'],
  'math.h': ['acos', 'acosf', 'acosh', 'acoshf', 'acoshl', 'acosl', 'asin', 'asinf', 'asinh', 'asinhf', 'asinhl', 'asinl', 'atan', 'atan2', 'atan2f', 'atan2l', 'atanf', 'atanh', 'atanhf', 'atanhl', 'atanl', 'cbrt', 'cbrtf', 'cbrtl', 'ceil', 'ceilf', 'ceill', 'copysign', 'copysignf', 'copysignl', 'cos', 'cosf', 'cosh', 'coshf', 'coshl', 'cosl', 'erf', 'erfc', 'erfcf', 'erfcl', 'erff', 'erfl', 'exp', 'exp2', 'exp2f', 'exp2l', 'expf', 'expl', 'expm1', 'expm1f', 'expm1l', 'fabs', 'fabsf', 'fabsl', 'fdim', 'fdimf', 'fdiml', 'floor', 'floorf', 'floorl', 'fma', 'fmaf', 'fmal', 'fmax', 'fmaxf', 'fmaxl', 'fmin', 'fminf', 'fminl', 'fmod', 'fmodf', 'fmodl', 'frexp', 'frexpf', 'frexpl', 'hypot', 'hypotf', 'hypotl', 'ilogb', 'ilogbf', 'ilogbl', 'ldexp', 'ldexpf', 'ldexpl', 'lgamma', 'lgammaf', 'lgammal', 'llrint', 'llrintf', 'llrintl', 'llround', 'llroundf', 'llroundl', 'log', 'log10', 'log10f', 'log10l', 'log1p', 'log1pf', 'log1pl', 'log2', 'log2f', 'log2l', 'logb', 'logbf', 'logbl', 'logf', 'logl', 'lrint', 'lrintf', 'lrintl', 'lround', 'lroundf', 'lroundl', 'modf', 'modff', 'modfl', 'nan', 'nanf', 'nanl', 'nearbyint', 'nearbyintf', 'nearbyintl', 'nextafter', 'nextafterf', 'nextafterl', 'nexttoward', 'nexttowardf', 'nexttowardl', 'pow', 'powf', 'powl', 'remainder', 'remainderf', 'remainderl', 'remquo', 'remquof', 'remquol', 'rint', 'rintf', 'rintl', 'round', 'roundf', 'roundl', 'scalbln', 'scalblnf', 'scalblnl', 'scalbn', 'scalbnf', 'scalbnl', 'sin', 'sinf', 'sinh', 'sinhf', 'sinhl', 'sinl', 'sqrt', 'sqrtf', 'sqrtl', 'tan', 'tanf', 'tanh', 'tanhf', 'tanhl', 'tanl', 'tgamma', 'tgammaf', 'tgammal', 'trunc', 'truncf', 'truncl'],
  'stdatomic.h': ['atomic_flag_clear', 'atomic_flag_clear_explicit', 'atomic_flag_test_and_set', 'atomic_flag_test_and_set_explicit', 'atomic_signal_fence', 'atomic_thread_fence'],
  'stdio.h': ['clearerr', 'fclose', 'feof', 'ferror', 'fflush', 'fgetc', 'fgetpos', 'fgets', 'fopen', 'fprintf', 'fputc', 'fputs', 'fread', 'freopen', 'fscanf', 'fseek', 'fsetpos', 'ftell', 'fwrite', 'getc', 'getchar', 'perror', 'printf', 'putc', 'putchar', 'puts', 'remove', 'rename', 'rewind', 'scanf', 'setbuf', 'setvbuf', 'snprintf', 'sprintf', 'sscanf', 'tmpfile', 'tmpnam', 'ungetc', 'vfprintf', 'vfscanf', 'vprintf', 'vscanf', 'vsnprintf', 'vsprintf', 'vsscanf'],
  'stdlib.h': ['abort', 'abs', 'aligned_alloc', 'at_quick_exit', 'atexit', 'atof', 'atoi', 'atol', 'atoll', 'bsearch', 'calloc', 'div', 'exit', 'free', 'getenv', 'labs', 'ldiv', 'llabs', 'lldiv', 'malloc', 'mblen', 'mbstowcs', 'mbtowc', 'qsort', 'quick_exit', 'rand', 'realloc', 'srand', 'strtod', 'strtof', 'strtol', 'strtold', 'strtoll', 'strtoul', 'strtoull', 'system', 'wcstombs', 'wctomb'],
  'string.h': ['memchr', 'memcmp', 'memcpy', 'memmove', 'memset', 'strcat', 'strchr', 'strcmp', 'strcoll', 'strcpy', 'strcspn', 'strerror', 'strlen', 'strncat', 'strncmp', 'strncpy', 'strpbrk', 'strrchr', 'strspn', 'strstr', 'strtok', 'strxfrm'],
};

/** C++ の標準ライブラリの関数（std:: の名前） */
export const STD_CPP_FUNCTIONS = [
  // <algorithm>
  'all_of', 'any_of', 'none_of', 'for_each', 'for_each_n', 'count', 'count_if', 'mismatch', 'find', 'find_if', 'find_if_not', 'find_end',
  'find_first_of', 'adjacent_find', 'search', 'search_n', 'copy', 'copy_if', 'copy_n', 'copy_backward', 'move_backward', 'fill', 'fill_n',
  'transform', 'generate', 'generate_n', 'remove', 'remove_if', 'remove_copy', 'remove_copy_if', 'replace', 'replace_if', 'replace_copy',
  'replace_copy_if', 'swap_ranges', 'iter_swap', 'reverse_copy', 'rotate', 'rotate_copy', 'shuffle', 'sample', 'unique', 'unique_copy',
  'is_partitioned', 'partition', 'partition_copy', 'stable_partition', 'partition_point', 'is_sorted', 'is_sorted_until', 'partial_sort',
  'partial_sort_copy', 'stable_sort', 'nth_element', 'lower_bound', 'upper_bound', 'binary_search', 'equal_range', 'merge', 'inplace_merge',
  'includes', 'set_difference', 'set_intersection', 'set_symmetric_difference', 'set_union', 'is_heap', 'is_heap_until', 'make_heap',
  'push_heap', 'pop_heap', 'sort_heap', 'max_element', 'min_element', 'minmax', 'minmax_element', 'clamp', 'equal', 'lexicographical_compare',
  'is_permutation', 'next_permutation', 'prev_permutation',
  // <numeric>
  'iota', 'accumulate', 'inner_product', 'adjacent_difference', 'partial_sum', 'reduce', 'exclusive_scan', 'inclusive_scan',
  'transform_reduce', 'gcd', 'lcm',
  // <string>
  'stol', 'stoll', 'stoul', 'stoull', 'stof', 'stold', 'to_wstring',
  // <iomanip>（setw・setfill・setprecision は ADR-052 で使える）
  'quoted', 'setbase', 'setiosflags', 'resetiosflags', 'put_time', 'get_time', 'put_money', 'get_money',
  // <utility>
  'make_pair', 'move', 'forward', 'exchange',
  // <memory>（make_unique・make_shared は ADR-046 で使える）
  'dynamic_pointer_cast', 'static_pointer_cast', 'const_pointer_cast', 'allocate_shared',
  // <iterator>
  'advance', 'distance', 'next', 'prev', 'begin', 'end', 'back_inserter',
];
