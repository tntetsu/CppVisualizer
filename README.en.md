# CppVisualizer

<!-- 反映済み: ADR-054 -->

> 🚀 **[Live Demo (C++ version)](https://tntetsu.github.io/CppVisualizer/)** and **[Live Demo (C version)](https://tntetsu.github.io/CppVisualizer/c/)** — hosted on GitHub Pages

> [日本語の README](README.md)

> 📖 **User manual: [C++ version](manual/cpp/manual.en.html), [C version](manual/c/manual.en.html)** — also available from the “?” button at the top right of the screen

A web application for programming education that visualizes how C and C++ programs run, step by step. One interpreter runs both C and C++, published as two sites: the C++ version (**CppVisualizer**, at the site root) and the C version (**CVisualizer**, at `c/`).

It uses the same screen and the same **12 visualization views** as [JSVisualizer](https://github.com/tntetsu/JSVisualizer) (JavaScript), [PyVisualizer](https://github.com/tntetsu/PyVisualizer) (Python) and [JavaVisualizer](https://github.com/tntetsu/JavaVisualizer) (Java), and lets you step through C and C++ programs by expression, statement, or function call.

![CppVisualizer in Run mode](manual/cpp/en/screen-run.png)

Just open it in a browser (no C or C++ compiler needed). All code runs inside the browser and is never sent to a server.

---

## Features

### Pointers, references and memory drawn with arrows

Pointers and memory are at the heart of learning C and C++. The Memory view draws the variables of each function (the stack) separately from memory allocated with `malloc` or `new` (the heap), and shows **each pointer and reference as an arrow to the variable, array element or box it points to**. In C, you can see `p` and `q` inside `swap(&x, &y)` pointing to the caller’s `x` and `y`; in C++, arrows go from reference parameters and from `this` in member functions to the objects they refer to. Freed memory and variables of finished functions are drawn with dotted lines; memory that was never freed gets an orange frame.

| C: pointers (`swap`) | C++: references (`swap_values`) | C++: `this` in a member function |
|---|---|---|
| ![p and q in swap point to x and y in main](manual/c/en/view-memory.png) | ![the references a and b refer to x and y in main](manual/cpp/en/view-memory.png) | ![this points to the object a in main](manual/cpp/en/view-memory-class.png) |

Other views write pointers as expressions such as `&x`, `&a[2]` and `&s.y`, and show variables that have no value yet as `?`. In C++, a `vector` is drawn as cells like an array, a `map` as a box of key → value cells, and a `string` as text.

### Undefined behavior is detected and explained

Mistakes whose result is not defined in real C and C++ (**undefined behavior**) are not imitated; they are detected on the spot, the program stops, and the mistake is explained: going outside an array or `vector`, using memory after `free` or `delete`, freeing twice, mixing up `new[]` and `delete`, reading a variable that has no value yet, dereferencing `NULL` or `nullptr`, using a variable of a finished function through a pointer, using a reference, pointer or iterator taken before a `vector` reallocated, `int` overflow, and so on. At the end of the program, memory that was never freed is reported.

### An interpreter written for C and C++, compared with real gcc and g++

Programs run on a built-in C and C++ interpreter (written in JavaScript). Type sizes (`int` is 4 bytes, pointers are 8 bytes), integer division and overflow, `unsigned` wrap-around, `printf` formatting, when C++ destructors are called, and the `what()` text of exceptions all behave as with `gcc` and `g++` on 64-bit Linux.

Correctness is checked by running the same programs with real `gcc` and `g++` and comparing — not only the output, but also **the sequence of variable states extracted line by line with `gdb`** (see [Tests](#tests)).

### Errors and warnings

Syntax and compile errors are explained for beginners in Japanese and use the same wording as `gcc` and `g++` in English. Code that they warn about but whose meaning is defined (`if (x = 1)`, unused variables, etc.) does not stop the program; it is reported as a warning.

### Stepping and visualization views

Stepping (four granularities — Expr, Human, Stmt, Func — forward and back) and the 12 views (Variable, Exec Trace, Call Stack, Lifetime, Memory, Expr, Subst, Control Flow, Heatmap, Call Tree, Arrays, Objects) are shared with JSVisualizer. See the manual ([C++ version](manual/cpp/manual.en.html), [C version](manual/c/manual.en.html)) for details.

## Supported C and C++

**C** (C17):
`int`, `long`, `short`, `char`, `unsigned`, `double`, `float`, `bool`, `size_t`, `int32_t` (the `<stdint.h>` types), arrays (1-D and 2-D), pointers (including pointers to pointers), structs (`typedef`), `enum`, `const`, `if`, `while`, `do`/`while`, `for`, `switch`, `goto` with labels (leaving nested loops at once, jumping to clean-up code; in C++, a `goto` that skips an initialization is the same error as g++), functions (pass by value and by pointer, arrays and structs as arguments, recursion, prototypes, `static` variables), global variables, `#include <…>` and `#define`. Library: `printf`, `scanf`, `puts`, `fgets`, `sprintf`; `malloc`, `calloc`, `realloc`, `free`; the main functions of `string.h`, `math.h` and `ctype.h`; `rand` (same sequence as real glibc).

Pointers to functions, `qsort` and `bsearch` (the comparison function is called in the same order as real glibc), and variadic functions (`int sum(int n, ...)` with `<stdarg.h>`; the values passed are shown as `...`, and a `va_list` points to the next value to read) and `assert` (`<assert.h>`; when the condition is false, execution stops on that line and the condition is shown; with `#define NDEBUG` before the header it does nothing) are also supported.

Threads: `pthread_create`, `pthread_join`, `pthread_detach` and `pthread_exit` from `<pthread.h>`, `pthread_mutex_t` (`lock`, `unlock`, `trylock`), `pthread_cond_t` (`wait`, `signal`, `broadcast`), `sleep` and `usleep` from `<unistd.h>` (`usleep` needs `#define _DEFAULT_SOURCE`, as with gcc), and `atomic_int`, `_Atomic int`, `atomic_fetch_add` and so on from `<stdatomic.h>`. Arguments and return values such as `(void *)(intptr_t)1` work too. The Flow view shows a heading and the state of each thread. Threads switch only where they wait, so every run takes the same order. Data races stop as undefined behavior at the same place as the real ThreadSanitizer, and so do joining a joined thread, unlocking a mutex you do not hold, and similar mistakes.

Not supported yet: macros that expand to statements, declarations or types, conditional preprocessing (`#if`, `#ifdef`), nested functions (a gcc extension), identifiers with non-ASCII characters (`int π`), casts to pointer-to-function types, pointers to arrays, variable-length arrays, `union`, bit-fields, the address of a label (`&&name`, a GNU extension), file input/output.

**C++** (C++17): everything in C, plus `cout`, `cin` and `getline`, formatting manipulators (`setw`, `setfill` and `setprecision` from `<iomanip>`, and `fixed`, `left`, `hex`, `boolalpha` and others), string streams (`stringstream`, `ostringstream` and `istringstream` from `<sstream>`; the contents and the read position are shown as `"12▸ 34 56"`), references (pass by reference), function overloading and default arguments, `new`/`delete` (`new[]`/`delete[]`), `nullptr`, `auto` (also as a function return type), range-based `for` (including structured bindings, `for (auto &[k, v] : m)`, and your own classes with `begin()` and `end()`), structured binding declarations (`auto [q, r] = divmod(17, 5);`), variadic functions (`<cstdarg>`), `string`, `vector` (including `emplace_back`, and construction from an iterator range such as `vector<int> w(v.begin(), v.end());`), `deque` (`push_front` and `pop_front`; references taken before adding at the front still refer to the same elements), `map`, `pair` (`make_pair`, comparisons; also `{ }` inside expressions such as `return {a, b};`), `queue`, `stack`, `priority_queue` (also with `greater`; structs with `operator<`, comparison types and lambda comparisons with `decltype(cmp)` work too), `set`, `unordered_map` and `unordered_set` (the iteration order and the bucket count match the real library; `reserve` too), `multiset` (equal values in the same order as the real library), iterators (`auto it = v.begin();`, `m.find(k)`, `v.erase(it)`; dereferencing `end()` and using invalidated iterators stop as undefined behavior), `sort` (also with a comparison function or lambda, called in the same order as libstdc++), `reverse`, `max`, `min`, `swap`, `find`, `count`, `max_element`, `min_element`, `lower_bound`, `upper_bound` and `binary_search` from `<algorithm>`, `find_if`, `find_if_not`, `count_if`, `all_of`, `any_of`, `none_of`, `for_each`, `transform` and `remove_if` that take a function (lambda, function or function object, called in the same order and the same number of times as the real library), plus `fill`, `copy`, `remove` and `unique`, `accumulate`, `iota`, `gcd` and `lcm` from `<numeric>`, `distance`, `next`, `prev` and `advance` from `<iterator>`, smart pointers `unique_ptr`, `shared_ptr` and `weak_ptr` (`make_unique`, `make_shared`, `std::move`; arrows to the HEAP box and the owner count `use_count` are shown, memory is released automatically at the same points as the real program, and a `shared_ptr` cycle is reported as a leak), threads with `std::thread` (`join`, `detach`, `vector<thread>`, `std::move`, `this_thread::sleep_for`), `mutex` (`lock_guard`, `unique_lock`, `scoped_lock`, `std::lock`), `atomic<int>`, `condition_variable` (`wait`, `notify_one`, `notify_all`), and `std::async` with `future` and `promise` (the Flow view shows a heading and the state of each thread; threads switch only where they wait in `join`, `sleep_for`, on a `mutex`, in `wait` or in `get`, so every run takes the same order; unsynchronized reads and writes (data races) stop as undefined behavior at the same place as the real ThreadSanitizer; `system_error` and `future_error` can be caught with `catch`), lambda expressions (captures `[x]`, `[&x]`, `[=]`, `[&]`), classes (`public`/`private`/`protected`, member functions, constructors, destructors (elements in a `vector` are destroyed in the same order as the real library), nested classes, `using iterator = int *;`), inheritance and virtual functions (`virtual`, `override`, pure virtual functions, virtual destructors), operator overloading (`+`, `==`, `<`, `+=`, `cout << obj`, `*it` and `it->x` of iterators, and so on), and exceptions (`try`/`catch`/`throw` and the standard exceptions).

Functions returning references (`int &first(…)`, `Vec &operator+=`, `operator[]`, `operator=`, `++`) function objects (classes with `operator()`, which can also be passed to `sort` as the comparison), conversion operators (`operator int()`, `explicit operator bool()`), static members (`static int count;`, `Counter::total()`), and the casts `int(x)` and `static_cast<int>(x)` are also supported.

Templates (`template <typename T>`): function templates (the types are deduced from the arguments, as in `maxOf(3, 5)`, or written as `maxOf<double>(…)`) and class templates (`Stack<int>`, with member functions defined inside the class). The call stack shows the chosen types, as in `maxOf<int>`, and variables are shown with their actual types (`int a`).

Type aliases (`using I = int;`), `constexpr` variables and functions (`const int N = 5;` and `constexpr int N = 5;` can be array sizes), `0b101` and `1'000'000`.

`using namespace std;` inside a block, unnamed parameters, enum names as types (`Color c`).

Not supported yet: `enum class`, enums inside a class, `auto v = {1, 2, 3};`, `if constexpr`, declarations inside conditions (`if (int n = f(); n > 0)`), `static_assert`, `= default`, `= delete`, attributes (`[[nodiscard]]`), multiple inheritance, template specialization, non-type template parameters (`template <int N>`), default template arguments, member functions of class templates defined outside the class, overloaded function templates, `mutable` lambdas and lambdas with `auto` parameters, reverse iterators (`rbegin`), other algorithms such as `stable_sort`, `next_permutation` and `copy_if`, `back_inserter` and range-based `for` with non-member `begin(r)` and `end(r)`, enums inside a class, `map<K, V, Cmp>` with a comparison type and other containers such as `multimap`, comparing `vector`s with `v == w`, user-defined hash types for `unordered_map`.

## Using it as a library (c-interpreter / cpp-interpreter)

The engine behind the site is also shipped as standalone C and C++ interpreters (0.x; the trace format may change). They run C and C++ in the browser alone and return the execution (the trace) one expression evaluation at a time, for your own visualizer, auto-grader or learning-log analysis. Undefined behavior comes back as an error with its kind, so mistakes that "happen to work" can be told apart.

```js
import { run, createDebugger, toJSON } from 'https://tntetsu.github.io/CppVisualizer/lib/c-interpreter-0.1.24.js';

const result = run(`#include <stdio.h>
int main(void) {
    int a[3] = {1, 2, 3};
    int *p = &a[1];
    printf("%d\\n", p[2]);
    return 0;
}`);
result.status;   // 'runtime-error' (mistakes in the program do not throw; you get a status and an error)
result.error;    // { type: 'UndefinedBehavior:out-of-bounds', message: "index 3 out of bounds for type 'int [3]'", line: 5, column: 20 }
result.trace;    // array of events (start and end of each expression and statement, with a snapshot of the variables)

const dbg = createDebugger(result);   // step through by the same "human" units as the site
```

For C++ use `cpp-interpreter-0.1.24.js` (same API). There is also a Node CLI (`node c-interpreter-cli-0.1.24.mjs main.c --trace out.json`). The API, trace format, value JSON (a pointer is the box it points into and the position), Known Limitations and versioning are in [docs/library.en.md](docs/library.en.md); a minimal example is [lib/example.html](lib/example.html).

## Running locally

The shared core (JSInterpreter, branch `feature/interp-core`) and the screen (JSVisualizer, branch `feature/multilang`) must be checked out in sibling directories.

```bash
git -C ../JSInterpreter worktree add ../JSInterpreter-core feature/interp-core
git -C ../JSVisualizer worktree add ../JSVisualizer-multilang feature/multilang
npm install
node scripts/build.mjs --serve   # http://127.0.0.1:8125/ (C++) and http://127.0.0.1:8125/c/ (C)
npm run doctor                   # checks the development environment (gcc, gdb, sibling worktrees, Chromium)
```

## Tests

```bash
npm test                 # needs Node 22 or later, gcc, g++ and gdb
npm run coverage:check   # runs the same tests measuring which lines of src/ run, and lists untested lines with no reason in tests/coverage-allowlist.json
npm run test:dom         # screen regression test: compares every sample × every tab between the last commit and the working tree
npm run mutation:check   # mutation check: breaks the engine and the harness on purpose (hand-picked mutations) and checks that the tests notice
```

| Test | What it checks |
|---|---|
| `tests/oracle.test.js` | Output and exit code against real `gcc` (`-std=c17 -O0`) and `g++` (`-std=c++17 -O0`) |
| `tests/line-state.test.js` | The sequence of variable states against real programs stepped with `gdb` (`tests/tools/trace_states.py`) |
| `tests/compile-errors.test.js` | The line and `gcc`/`g++` wording of the first syntax or compile error (`tests/structure.test.js`: correct programs are not rejected) |
| `tests/precedence.test.js`, `tests/sequence.test.js` | Large numbers of random expressions against the real thing (operator precedence, warnings on evaluation order) |
| `tests/format.test.js` | About 3,000 `printf` conversion specifications against glibc |
| `tests/notices.test.js` | Warnings against `gcc`’s and `g++`’s warnings |
| `tests/ub.test.js` | Undefined behavior is detected and stops the program (not compared with the real thing) |
| `tests/cpp.test.js` | C++ features not supported yet stop with “not supported yet”; `cerr` |
| `tests/messages-en.test.js` | No Japanese left in English error messages |
| `tests/adr-examples.test.js`, `tests/value-model.test.js` | User-visible examples of design decisions (ADRs); how values are shown on screen |
| `tests/library.test.js` | Imports the standalone interpreter files in Node and a browser and checks the promised API, value JSON shapes, CLI and the Known Limitations examples |
| `tests/ui-memory.test.js`, `tests/manual.test.js` | Where the arrows on screen start and end (in a browser); the manual’s images and links |

## Documents (in Japanese)

- [Development plan](docs/development-plan.md) (phase status) and a report for each phase (`docs/phase0-report.md` …)
- Design decisions: [docs/adr/](docs/adr/)
- The interpreter on its own (library and CLI): [docs/library.en.md](docs/library.en.md) (in English; [ADR-028](docs/adr/ADR-028-interpreter-library.md))
- Harness (the mechanisms that enforce the rules): [docs/harness/](docs/harness/README.md)

## License

[MIT](LICENSE)
