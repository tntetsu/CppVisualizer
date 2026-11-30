# CppVisualizer

> 🚀 **[Live Demo (C version)](https://tntetsu.github.io/CppVisualizer/c/)** — hosted on GitHub Pages

> [日本語の README](README.md)

> 📖 **[User manual (C version)](manual/c/manual.en.html)** — also available from the “?” button at the top right of the screen

A web application for programming education that visualizes how C and C++ programs run, step by step. The C version (**CVisualizer**) comes first; the C++ version will be built on top of it (in preparation).

It uses the same screen and the same **12 visualization views** as [JSVisualizer](https://github.com/tntetsu/JSVisualizer) (JavaScript), [PyVisualizer](https://github.com/tntetsu/PyVisualizer) (Python) and [JavaVisualizer](https://github.com/tntetsu/JavaVisualizer) (Java), and lets you step through C programs by expression, statement, or function call.

![CVisualizer in Run mode](manual/c/en/screen-run.png)

Just open it in a browser (no C compiler needed). All code runs inside the browser and is never sent to a server.

---

## Features

### Pointers and memory drawn with arrows

Pointers and memory are at the heart of learning C. The Memory view draws the variables of each function (the stack) separately from memory allocated with `malloc` (the heap), and shows **each pointer as an arrow to the variable, array element or box it points to**. You can see `p` and `q` inside `swap(&x, &y)` pointing to the caller’s `x` and `y`, and an arrow moving two elements ahead after `p = p + 2`. Freed memory and variables of finished functions are drawn with dotted lines; memory that was never freed gets an orange frame.

| Pointers (`swap`) | A linked list built with `malloc` |
|---|---|
| ![p and q in swap point to x and y in main](manual/c/en/view-memory.png) | ![nodes allocated with malloc linked by next](manual/c/en/view-memory-heap.png) |

Other views write pointers as C expressions such as `&x`, `&a[2]` and `&s.y`, and show variables that have no value yet as `?`.

### Undefined behavior is detected and explained

Mistakes whose result is not defined in real C (**undefined behavior**) are not imitated; they are detected on the spot, the program stops, and the mistake is explained: going outside an array, using memory after `free`, freeing twice, reading a variable that has no value yet, dereferencing `NULL`, using a variable of a finished function through a pointer, `int` overflow, and so on. At the end of the program, memory that was never freed is reported.

### An interpreter written for C, compared with real gcc

Programs run on a C interpreter built into CVisualizer (written in JavaScript). Type sizes (`int` is 4 bytes, pointers are 8 bytes), integer division and overflow, `unsigned` wrap-around and `printf` formatting all behave as with `gcc` on 64-bit Linux.

Correctness is checked by running the same programs with real `gcc` and comparing — not only the output, but also **the sequence of variable states extracted line by line with `gdb`** (see [Tests](#tests)).

### Errors and warnings

Syntax and compile errors are explained for beginners in Japanese and use the same wording as `gcc` in English. Code that `gcc` warns about but whose meaning is defined (`if (x = 1)`, unused variables, etc.) does not stop the program; it is reported as a warning.

### Stepping and visualization views

Stepping (four granularities — Expr, Human, Stmt, Func — forward and back) and the 12 views (Variable, Exec Trace, Call Stack, Lifetime, Memory, Expr, Subst, Control Flow, Heatmap, Call Tree, Arrays, Objects) are shared with JSVisualizer. See the [manual](manual/c/manual.en.html) for details.

## Supported C

`int`, `long`, `short`, `char`, `unsigned`, `double`, `float`, `bool`, arrays (1-D and 2-D), pointers (including pointers to pointers), structs (`typedef`), `enum`, `const`, `if`, `while`, `do`/`while`, `for`, `switch`, functions (pass by value and by pointer, arrays and structs as arguments, recursion, prototypes, `static` variables), global variables, `#include <…>` and `#define`. Library: `printf`, `scanf`, `puts`, `fgets`, `sprintf`; `malloc`, `calloc`, `realloc`, `free`; the main functions of `string.h`, `math.h` and `ctype.h`; `rand` (same sequence as real glibc).

Not supported yet: pointers to functions (`qsort`), pointers to arrays, variable-length arrays, `union`, bit-fields, `goto`, file input/output.

## Running locally

The shared core (JSInterpreter, branch `feature/interp-core`) and the screen (JSVisualizer, branch `feature/multilang`) must be checked out in sibling directories.

```bash
git -C ../JSInterpreter worktree add ../JSInterpreter-core feature/interp-core
git -C ../JSVisualizer worktree add ../JSVisualizer-multilang feature/multilang
npm install
node scripts/build.mjs --serve   # http://127.0.0.1:8125/c/
npm run doctor                   # checks the development environment (gcc, gdb, sibling worktrees, Chromium)
```

## Tests

```bash
npm test                 # needs Node 22 or later, gcc and gdb
npm run coverage:check   # runs the same tests measuring which lines of src/ run, and lists untested lines with no reason in tests/coverage-allowlist.json
npm run test:dom         # screen regression test: compares every sample × every tab between the last commit and the working tree
npm run mutation:check   # breaks the engine and the harness on purpose and checks that the tests notice
```

| Test | What it checks |
|---|---|
| `tests/oracle.test.js` | Output and exit code against real `gcc` (`-std=c17 -O0`) |
| `tests/line-state.test.js` | The sequence of variable states against real programs stepped with `gdb` (`tests/tools/trace_states.py`) |
| `tests/compile-errors.test.js` | The line and `gcc` wording of the first syntax or compile error (`tests/structure.test.js`: correct programs are not rejected) |
| `tests/precedence.test.js`, `tests/sequence.test.js` | Large numbers of random expressions against the real thing (operator precedence, warnings on evaluation order) |
| `tests/format.test.js` | About 3,000 `printf` conversion specifications against glibc |
| `tests/notices.test.js` | Warnings against `gcc`’s warnings |
| `tests/ub.test.js` | Undefined behavior is detected and stops the program (not compared with the real thing) |
| `tests/messages-en.test.js` | No Japanese left in English error messages |
| `tests/adr-examples.test.js`, `tests/value-model.test.js` | User-visible examples of design decisions (ADRs); how values are shown on screen |
| `tests/ui-memory.test.js`, `tests/manual.test.js` | Where the arrows on screen start and end (in a browser); the manual’s images and links |

## Documents (in Japanese)

- [Development plan](docs/development-plan.md) (phase status) and a report for each phase (`docs/phase0-report.md` …)
- Design decisions: [docs/adr/](docs/adr/)
- Harness (the mechanisms that enforce the rules): [docs/harness/](docs/harness/README.md)

## License

[MIT](LICENSE)
