# c-interpreter / cpp-interpreter: the C and C++ interpreters on their own (library and CLI)

> [日本語](library.md)

The CppVisualizer engine, shipped apart from the site as a standalone C and C++ interpreter ([ADR-028](adr/ADR-028-interpreter-library.md), in Japanese). It runs C and C++ programs **in the browser alone** and returns the execution (the trace) **one expression evaluation at a time**, so you can build it into your own visualizer, auto-grader or learning-log analysis.

- **Undefined behavior is stopped and explained**: out-of-bounds indexing, use after free, double free, reading an uninitialized value, dereferencing a null pointer, signed integer overflow and more are returned with their kind (`UndefinedBehavior:out-of-bounds` and so on). An auto-grader can tell apart the mistakes that a real compiler lets "happen to work".
- **Memory comes as boxes and arrows**: a pointer says which box it points into and where, and box numbers stay the same for the whole run. Freed boxes, boxes whose scope has ended and leaked allocations are all visible.
- It is the same engine as the CppVisualizer site, tested against real gcc and g++ (output and exit status) and gdb (how variables change). English errors use the gcc / g++ wording.
- There are two files, one for C (`c-interpreter.js`) and one for C++ (`cpp-interpreter.js`). Both contain the same engine and differ only in which language they read the source as. The API is the same.
- **In 0.x versions the trace format may change.** To reproduce results in research, use a versioned URL.

## Usage

### Browser

One ES module with no dependencies (the shared core and `@lezer/cpp` are bundled in).

```html
<script type="module">
  import { run, createDebugger, toJSON } from 'https://tntetsu.github.io/CppVisualizer/lib/c-interpreter-0.1.24.js';

  const result = run(`#include <stdio.h>
int main(void) {
    int x = 1 + 2 * 3;
    printf("%d\\n", x);
    return 0;
}`);
  console.log(result.status);        // 'ok'
  console.log(result.output);        // ['7']
  console.log(result.exitCode);      // 0
  console.log(result.trace.length);  // number of events, one per expression evaluation
</script>
```

| URL | Contents |
|---|---|
| `https://tntetsu.github.io/CppVisualizer/lib/c-interpreter-X.Y.Z.js`, `cpp-interpreter-X.Y.Z.js` | That version (never changes; use these for research) |
| `https://tntetsu.github.io/CppVisualizer/lib/c-interpreter.js`, `cpp-interpreter.js` | The latest released version (changes when a new version comes out) |
| `https://tntetsu.github.io/CppVisualizer/lib/example.html` | A minimal example (choose C or C++, run, and show the trace as a table; one HTML file) |

### Node

Download `c-interpreter-X.Y.Z.js` / `cpp-interpreter-X.Y.Z.js` from a [GitHub Release](https://github.com/tntetsu/CppVisualizer/releases) (tag `cpp-interpreter-vX.Y.Z`) and import it (not on npm yet; Node 22 or later).

```js
import { run } from './cpp-interpreter-0.1.24.js';
const { status, output, error } = run(source, { stdin: '3 4\n' });
```

### CLI

`c-interpreter-cli-X.Y.Z.mjs` and `cpp-interpreter-cli-X.Y.Z.mjs` in the Release (one file each, library included). **The language is set by which CLI you run** (the file extension is ignored).

```bash
node c-interpreter-cli-0.1.24.mjs main.c                    # print the output
node c-interpreter-cli-0.1.24.mjs main.c input.txt          # scanf reads input.txt (same as --stdin input.txt)
node cpp-interpreter-cli-0.1.24.mjs main.cpp --trace out.json   # write the trace as JSON (traceToJSON format)
```

| Option | Meaning |
|---|---|
| `--stdin FILE` | Input for `scanf` and `cin` (same as the second argument) |
| `--lang en\|ja` | Language of error messages and notices (default `en`) |
| `--max-steps N` | Maximum number of events to record (default 2,000,000) |
| `--trace FILE` | Write `{ version, language, status, output, error, exitCode, leaks, trace }` as JSON |
| `--no-env` | With `--trace`, leave out each event's variables (`env`) and types (`types`) |
| `--version` | Print the version |

Without an input file, `main.stdin` is read if it exists. The program's output goes to stdout; errors, notices, leaks and the event count go to stderr. English errors look like the real tools (syntax and compile errors as `main.c:5:5: error: expected ',' or ';' before 'return'`, undefined behavior in the UBSan form `main.c:8:20: runtime error: index 2 out of bounds for type 'int [2]'`, an uncaught C++ exception as `terminate called after throwing an instance of 'std::out_of_range'` followed by a `what():` line). The exit code is the program's own on normal completion (`main`'s return value or `exit`'s argument), 1 on an error or the step limit, and 2 on a usage error. Inside this repository `node scripts/run.mjs` is the same tool (a `.cpp` extension means C++).

## API

Only these exports are promised (the same in `c-interpreter.js` and `cpp-interpreter.js`). The engine's internals (internal value representations, AST contents) are not.

| Export | What it does |
|---|---|
| `run(source, options?)` | Runs the program and returns the result. **Never throws for mistakes in the program** (syntax, compile, undefined behavior, exceptions) |
| `createDebugger(result)` | Makes a step-through tool from a `run` result (also works on a trace that stopped with an error) |
| `toJSON(value)` | Turns a trace value into a fixed, JSON-safe shape (see "Value JSON" below) |
| `repr(value)` | How the value is written in C, as on the site (`'a'`, `&a[1]`, `{1, 2, 3}`, `Point{1, 2}`, `"hi"`, `?`). Never calls user code |
| `typeName(value)` | The value's type name (`int [3]`, `struct P`, `int *`, `vector<int>`). `null` for numbers, whose type the value alone does not decide |
| `traceToJSON(trace, options?)` | Turns a whole trace into JSON-safe form (for storing learning logs) |
| `VERSION` | The version (`'0.1.24'`; the same for C and C++) |
| `BUILD` | Build information `{ version, core, coreCommit, commit, source, language }` (shared-core tag and commit, CppVisualizer commit, `'c'` or `'cpp'`) |

### run(source, options?)

`source` is the contents of one file and needs a `main`. Only standard headers can be `#include`d (no headers of your own with `#include "…"`, no multiple files). Command-line arguments (`argv`) cannot be passed.

| Option | Default | Meaning |
|---|---|---|
| `maxSteps` | 100,000 | Maximum number of events to record (a stopped trace may run a little past it). Beyond it, the run stops with `status: 'step-limit'` (protection against infinite loops) |
| `stdin` | `''` | The text read by `scanf`, `getchar`, `fgets` and `cin`. Input read is not echoed into the output (as when real programs read piped stdin) |
| `lang` | `'en'` | Language of error messages and notices. `'en'` uses the gcc / g++ wording; `'ja'` gives beginner-friendly Japanese explanations |

The result is `{ status, source, trace, output, consoleLogs, error, exitCode, leaks }`:

| Field | Contents |
|---|---|
| `status` | `'ok'`, `'syntax-error'` (syntax errors, compile errors and constructs not supported yet), `'runtime-error'` (undefined behavior, uncaught exceptions and so on), `'step-limit'` or `'internal-error'` (a bug in the engine; please report it) |
| `trace` | The array of events (see "Trace format"). On an error, the events up to where it stopped. Empty for `syntax-error` |
| `output` | The output as an array of lines (stdout bytes decoded as UTF-8 and split at newlines, `printf` and `cout` in the order written; a last line without a newline still counts) |
| `consoleLogs` | Output pieces `{ atIndex, level: 'log', text, eol }`, plus notices `{ atIndex: 0, level: 'warn', text }` (code gcc warns about but which is not stopped, such as `if (x = 1)` or unused variables) and the leak report (on the last event, worded like LeakSanitizer). `atIndex` is the event where it was written |
| `error` | `null`, or `{ type, message, line, column }` (table below). `message` is the text alone, without the kind or line (its wording may change between versions) |
| `exitCode` | `main`'s return value or `exit()`'s argument (0–255). `null` when the run stopped on an error |
| `leaks` | Allocations not freed at the end, `[{ bytes, line, type, alloc }]` (`alloc` is `'malloc'`, `'new'` or `'new[]'`) |

| What happened | `status` | `error.type` | `error.message` (`'en'`) |
|---|---|---|---|
| Syntax error | `syntax-error` | `'SyntaxError'` | gcc's wording (`expected ';' before '}' token`) |
| A construct, header or function not supported yet | `syntax-error` | `'Unsupported'` | `the address of a label (&&label) is not supported yet`, `the header <stdint.h> is not supported yet`, … |
| Compile error (static checks, including some stricter than gcc) | `syntax-error` | `'CompileError'` | gcc / g++ wording (`invalid conversion from 'void*' to 'int*' [-fpermissive]`) |
| Undefined behavior, or an error that also aborts a real program | `runtime-error` | `'UndefinedBehavior:<kind>'` (table below) | Worded like AddressSanitizer / UBSan (`index 3 out of bounds for type 'int [3]'`) |
| Uncaught C++ exception | `runtime-error` | The thrown type's name (`'std::out_of_range'`, `'int'`, a class of your own) | The `what()` text (`null` when there is none) |
| "Not supported" found while running | `runtime-error` | `'Unsupported'` | `access to an object of type 'int' through a pointer to 'char' is not supported`, … |
| A failed `assert` (from 0.1.21; [ADR-051](adr/ADR-051-assert.md)) | `runtime-error` | `'AssertionFailed'` | The same text as the real program (``Assertion `n > 0' failed.``). The CLI prints `main.c:4: Assertion …` |
| Calls nested too deeply | `runtime-error` | `'StackOverflow'` | `stack overflow` |
| Step limit | `step-limit` | `null` | `Execution stopped: exceeded the maximum of N steps` |
| Bug in the engine | `internal-error` | `null` | The JavaScript error message |

If `error.type` starts with `'UndefinedBehavior:'` the learner's code is at fault; `'Unsupported'` means this tool cannot handle it (kept apart so that an auto-grader does not count a gap in the tool as the learner's mistake). With `'ja'`, `message` is a beginner-friendly explanation in Japanese.

| Undefined behavior kind | What happened |
|---|---|
| `out-of-bounds` | Read or wrote outside an array, a `malloc` block, a `string` or a `vector` |
| `use-after-free` | Used memory after `free` / `delete`, or used a pointer or reference to a `vector` element taken before the `vector` reallocated (from 0.1.20) |
| `double-free` | Freed the same block twice |
| `bad-free` | Freed something that did not come from `malloc` / `new`, or mixed up `new[]` and `delete` |
| `uninit` | Read a place that was never given a value |
| `null` | Read or wrote through a null pointer |
| `dangling` | Used a pointer or reference to a variable whose scope has ended, or an invalidated iterator |
| `overflow` | Signed integer overflow, a bad shift width, or a conversion out of range |
| `div-zero` | Integer division by zero |
| `pointer` | Subtracting pointers into different arrays, and the like |
| `missing-return` | A value-returning function ended without `return` and the value was used |
| `data-race` | Two threads read and wrote the same place without a `mutex` or `atomic` (from 0.1.18; stops at the same place as the real ThreadSanitizer) |
| `terminate` | A `std::thread` was destroyed without `join` or `detach` (the real program aborts with `std::terminate`) |
| `deadlock` | No thread can run any more (the real program hangs) |
| `other` | Anything else (writing to a string literal, a `printf` format that does not match the argument type, overlapping `memcpy`, locking the same `mutex` twice from the same thread, calling `wait` with a `unique_lock` that does not hold its mutex, joining a thread again with C's `pthread_join`, unlocking a `pthread_mutex_t` you do not hold, …) |

Only usage mistakes (`source` not a string, an unknown `lang`) throw a `TypeError`.

### createDebugger(result)

Walks a `run` result one step at a time, forwards or backwards (the trace already exists, so going back is instant).

| Operation | What it does |
|---|---|
| `stepIn()`, `stepBack()` | One event forward / back |
| `stepOver()`, `stepOut()` | Skip over the current node / run until the current function returns |
| `humanStep()`, `humanStepBack()` | Forward / back by the units a person reads (declarations, assignments, conditions, each loop iteration, calls and returns). Stops at the same places as the step buttons on the CppVisualizer site. The stopping points may change between versions |
| `continue(breakpoints)` | Run until a line such as `[{ line: 3 }]` is hit |
| `getCurrentEvent()` | The current event (`null` once finished) |
| `getVariables('local' \| 'all')` | The current variables (name → value; read values with `toJSON` / `repr`) |
| `getCallStack()` | The current call stack |
| `getConsoleOutput()` | The output pieces so far |
| `isDone()` | Whether the end has been reached |
| `cursor`, `trace` | Current position and the trace (read only) |

```js
const result = run(`int main(void) {
    int total = 0;
    for (int i = 0; i < 3; i++) {
        total += i;
    }
    return 0;
}`);
const dbg = createDebugger(result);
for (dbg.humanStep(); !dbg.isDone(); dbg.humanStep()) {
  console.log(dbg.getCurrentEvent().loc.line, repr(dbg.getVariables('all').total));
}
// 2 0 → 3 0 → 3 0 → 4 0 → 3 0 → … (stops at the for condition, update and body on each iteration)
```

### repr and typeName

`repr(value)` returns the C notation used on the site. A pointer is written as the C expression it points to (`&a[1]`, `&n`); a pointer into a nameless box (a `malloc` block, a string literal) as `→[0]` or `→.next`; a pointer to nothing as `NULL` in C and `nullptr` in C++; a place never given a value as `?`. Overloaded C++ `operator<<` is never called.

`typeName(value)` gives the type name when the value carries a type (`'int [3]'`, `'struct P'`, `'int *'`, `'char'`, `'string'`, `'vector<int>'`, `'map<string, int>'`, `'Node'`). **Numbers whose type the value alone does not decide (`int` or `double`, `long` or `long long`) give `null`**, because the engine does not tell them apart by value. The declared types are in `types` from `traceToJSON`.

## Trace format

`trace` is an array of events, one recorded when evaluation of an expression or statement starts (`enter`) and one when it ends (`exit`). Each event holds a snapshot of the variables at that moment, so any point can be revisited (omniscient debugging).

| Field | Contents |
|---|---|
| `phase` | `'enter'` (evaluation starts) or `'exit'` (ends) |
| `nodeType` | The kind of node (table below) |
| `loc`, `end` | Source position `{ line, column }` (both 1-based; `end` includes the last character). `end` is set for expression nodes only, `null` for statements |
| `depth` | Nesting depth of the node |
| `callDepth` | Function-call depth |
| `callStack` | The call stack `[{ name, loc, args, callId }]` (`callId` numbers each call, so calls to the same function can be told apart) |
| `env` | A snapshot of the variables: an array of name → value maps from the innermost scope outwards (the last one is the global variables) |
| `types` | `traceToJSON` only: the declared types of the variables in `env` (name → `'int'`, `'int *'`, `'int [3]'`, `'struct P'`, `'vector<int>'`). This is where `int` and `double` differ |
| `value` | The result of the evaluation (`exit` only; read with `toJSON` / `repr`) |
| `matchIdx` | Index of the matching `enter` / `exit` |
| `flow`, `flows` | Only in programs that create threads (`std::thread`, or `pthread_create` in C; from 0.1.18, [ADR-048](adr/ADR-048-threads.md)): `flow` is the number of the thread that ran this event, and `flows` lists all threads `[{ id, name, state, wait, loc }]` (`name` is `main` or `thread 1 (t)`, `state` is `'running'`, `'runnable'`, `'waiting'` or `'done'`, `wait` is what it waits for (`'join thread 1 (t)'`, `'lock m (held by main)'`, `'notify cv'`, `'get f (thread 1 (f))'`, and in C `'signal cv'`, `'sleep 1 s'`, `'usleep 500 us'`, …), and `loc` is the line where it stopped). `env` and `callStack` belong to the thread that is running at that point |

Other fields (`frameEnvs`, `globalBlockVars`, `leaked` on the last event) exist for the site and are not promised (`traceToJSON` leaves them out; leaks are in the result's `leaks`).

### Example: `int x = 1 + 2 * 3;`

```c
int main(void) {
    int x = 1 + 2 * 3;
    return 0;
}
```

gives 20 events.

| Index | phase | nodeType | value |
|---|---|---|---|
| 0 | enter | Program | |
| 1 | enter | BlockStatement (body of `main`) | |
| 2 | enter | VariableDeclaration | |
| 3 | enter | BinaryExpression (`1 + 2 * 3`) | |
| 4 | enter | Literal | |
| 5 | exit | Literal | `1` |
| 6 | enter | BinaryExpression (`2 * 3`) | |
| 7 | enter | Literal | |
| 8 | exit | Literal | `2` |
| 9 | enter | Literal | |
| 10 | exit | Literal | `3` |
| 11 | exit | BinaryExpression | `6` |
| 12 | exit | BinaryExpression | `7` |
| 13 | exit | VariableDeclaration | |
| 14 | enter | ReturnStatement | |
| 15 | enter | Literal | |
| 16 | exit | Literal | `0` |
| 17 | exit | ReturnStatement | `0` |
| 18 | exit | BlockStatement | `0` |
| 19 | exit | Program | |

### Node types

Constructs that mean the same as in JavaScript reuse the ESTree names; C and C++-specific constructs get new names ([ADR-003](adr/ADR-003-ast-and-trace.md), in Japanese).

| nodeType | C / C++ |
|---|---|
| `Program` | The whole program (initializing globals and `static` variables, then calling `main`) |
| `BlockStatement` | `{ … }` (function bodies too) |
| `VariableDeclaration` | A variable declaration (`int x = 1;`) |
| `ExpressionStatement`, `EmptyStatement` | An expression statement, `;` |
| `AssignmentExpression`, `UpdateExpression` | Assignment (`=`, `+=`, …), `++` / `--` |
| `Identifier`, `Literal`, `ThisExpression` | A name, a literal, `this` |
| `BinaryExpression`, `UnaryExpression`, `LogicalExpression` | Binary operators, unary operators (`*p`, `&x`, `-x`, `!x`), `&&` / `\|\|` |
| `ConditionalExpression`, `CastExpression`, `SizeofExpression` | The conditional operator, casts, `sizeof` |
| `CallExpression`, `MemberExpression` | Function calls; `s.x` / `p->x` / `a[i]` |
| `SequenceExpression` | The `,` operator (`i++, j--` in a `for` update and so on) |
| `IfStatement`, `SwitchStatement`, `WhileStatement`, `DoWhileStatement`, `ForStatement` | `if`, `switch`, `while`, `do while`, `for` |
| `BreakStatement`, `ContinueStatement`, `ReturnStatement` | `break`, `continue`, `return` |
| `CaseMatch` | The `case` of a `switch` that matched |
| `NewExpression`, `DeleteExpression` | C++ `new`, `delete` |
| `ConstructExpression` | A C++ expression that makes a temporary object (`Point(1, 2)`, `string(3, 'a')`) |
| `FieldInit` | One entry of a C++ constructor's member initializer list (`: val(v)`) |
| `ForOfStatement`, `RangeCheck`, `LoopBinding` | The C++ range `for` (`for (int x : v)`); the "is there a next element" check before each iteration; assigning the loop variable on each iteration |
| `LambdaExpression` | A C++ lambda expression |
| `TryStatement`, `ThrowStatement`, `CatchBinding` | C++ `try`, `throw`, and the point where `catch` takes the exception |

## Value JSON

Trace values are the engine's internal representations, which are not promised. Read them through `toJSON` / `traceToJSON`, which give the shapes below (these shapes are promised). `toJSON` never calls user code.

| C / C++ | JSON |
|---|---|
| `short`, `int`, `unsigned int`, `enum` values | A number (`3`) |
| 8-byte integers (`long`, `long long`, `unsigned long`, `size_t`) | `{"type": "int64", "value": "9223372036854775807"}` (always this shape; unsigned types as non-negative decimal) |
| `float`, `double` | A number (`0.5`). `NaN`, `Infinity`, `-Infinity` as `{"type": "double", "value": "NaN"}` |
| `char` (all three) | `{"type": "char", "code": 97, "value": "a"}` (`value` only for printable ASCII; `'\n'` is `{"type": "char", "code": 10}`) |
| `bool` (`_Bool`) | A boolean |
| Null pointer (`NULL`, `nullptr`) | `null` |
| A place never given a value (uninitialized) | `{"type": "uninit"}` |
| Array (box) | `{"type": "array", "elemType": "int", "id": 1, "region": "stack", "address": "0x7ffc…", "items": [...]}` (2-D arrays are arrays of arrays; inner arrays carry no `id`) |
| Struct or class object (box) | `{"type": "struct", "class": "P", "id": 2, "region": "stack", "address": "…", "attrs": {"x": 1, "c": …}}` (`class` is the C `struct` tag or `typedef` name, or the C++ class name. A derived object has its actual class, with base-class fields first in `attrs`) |
| `malloc` / `new` block (box) | The shapes above with `"region": "heap"` and `"alloc": "malloc"` (`"new"`, `"new[]"`). `"freed": true` once freed |
| String literal (box) | A `char` array with `"region": "rodata"` |
| Pointer | `{"type": "pointer", "to": "int", "target": box, "offset": 4, "path": "[1]", "address": "0x7ffc…"}`. `target` is the box pointed into, `offset` the byte offset from its start, `path` the position inside it in C notation (`"[1]"`, `".next"`, `"[1][0]"`; `null` when pointing outside the box) |
| Pointer to a variable (`&x`) | `{"type": "pointer", "to": "int", "variable": "x", "frame": 1, "address": "…"}` (`frame` is the `callId` of the call that owns the variable; `null` for globals) |
| Variadic arguments (C from 0.1.2, C++ from 0.1.3; [ADR-031](adr/ADR-031-variadic-functions.md), [ADR-032](adr/ADR-032-cpp-variadic-functions.md)) | The frame of a variadic function has a variable `...` holding the values passed (`{"type": "array", "elemType": "...", "items": [10, 20]}`; the element types are in `types["..."]` as `"int, double"`). A `va_list` is a pointer to the next element to read (`"to": "..."`; `typeName` gives `'va_list'`, `repr` gives `'&...[1]'`). Before `va_start` and after `va_end` it is `{"type": "uninit"}` |
| C++ reference (`int &r = x`) | Same as a pointer, with `"type": "reference"` |
| Function pointer, function called | `{"type": "function", "name": "add"}` (built-in functions such as `printf` too, by name only) |
| `std::string` | `{"type": "string", "value": "hi"}` |
| `std::vector` (box) | `{"type": "list", "class": "vector<int>", "id": 3, "region": "stack", "address": "…", "items": [...]}` |
| `queue`, `stack`, `priority_queue`, `set` (box; from 0.1.5) | Same shape as `vector` (`{"type": "list", "class": "priority_queue<int>", …, "items": [...]}`). `items` are in the same order as on screen (`queue` from the front, `stack` from the bottom, `priority_queue` in heap-array order, `set` in comparison order; [ADR-034](adr/ADR-034-queue-stack-set.md)) |
| `std::map` (box) | `{"type": "map", "class": "map<string, int>", "id": 4, …, "entries": [[key, value], ...]}` (in key order) |
| Iterator (the value of `v.begin()` or `m.find(k)`; from 0.1.9) | `{"type": "iterator", "class": "vector<int>::iterator", "target": box, "index": 0}`. `target` is the container it points into (a box for `vector`, `map` and `set`; `{"type": "string", …}` for `string`), `index` is the element position (`end()` is the number of elements; a `map` or `set` iterator whose element was erased has `null` and `"erased": true`). An invalidated iterator has a `null` `index` and `"invalid": true`, and its `repr` is `(invalid)` (from 0.1.20; stale pointers and references to `vector` elements also get `"invalid": true`, with a `null` `path`; [ADR-050](adr/ADR-050-stale-vector-pointers.md)). `class` always ends in `::iterator` (the value cannot tell `const_iterator` apart; the declared type is in the event's `types`). `repr` gives the same text as the screen: `→v[1]`, `→m["b"]`, `→s{4}`, `v.end()` |
| Lambda | `{"type": "lambda", "name": "lambda#1"}` |
| `std::thread`, `mutex`, `lock_guard`, `unique_lock` (from 0.1.18, [ADR-048](adr/ADR-048-threads.md)) | `{"type": "thread", "state": "thread 1"}` (the number of the running thread; `"joined"`, `"detached"` or `"no thread"` after `join` or `detach`, or when created without a function), `{"type": "mutex", "owner": "thread 1 (t)"}` (`null` when nobody holds it), `{"type": "lock", "mutex": pointer, "owns": true}` (for `scoped_lock lk(a, b);` the second and later mutexes are in `"more": [pointer]`), `{"type": "condition_variable", "state": "waiting: thread 1 (c)"}` (`"no waiters"` when no thread waits), `{"type": "future", "state": "ready"}` (also `"waiting (thread 1)"`, `"deferred"`, `"ready (exception)"` and `"no state"`), `{"type": "promise", "state": "not set"}` (`"set"`, `"no state"`). An `atomic<int>` is a value of the inner type, and durations such as `chrono::milliseconds` are `int64`. In C, `pthread_t`, `pthread_mutex_t` and `pthread_cond_t` have the same shapes as `thread`, `mutex` and `condition_variable` (a `pthread_t` is `{"type": "uninit"}` before it is set, and a global one is `"no thread"`). `_Atomic int` and `atomic_int` are values of the inner type. A pointer made from a number, as in `(void *)(intptr_t)7`, is `{"type": "pointer", "to": "void", "target": null, "address": "0x7"}` |
| Exception object | `{"type": "exception", "class": "std::out_of_range", "message": "…"}` |
| `cout`, `cin`, `endl` | `{"type": "stream", "name": "cout"}`, `{"type": "manipulator", "name": "endl"}` (manipulators such as `setw(5)` and `fixed` have the same shape; from 0.1.21) |
| `stringstream`, `ostringstream`, `istringstream` (from 0.1.21; [ADR-052](adr/ADR-052-iomanip-sstream.md)) | `{"type": "stringstream", "name": "stringstream", "text": "12 34 56", "pos": 2, "eof": false, "fail": false}`. `text` is the contents and `pos` is the next position to read (`null` for a write-only `ostringstream`). `repr` gives `"12▸ 34 56"` (`"12 34 56▸" (eof, fail)` after reading to the end) |

- **A box's `id` is the engine's box number and stays the same for the whole run** (so the same `malloc` block can be followed across events). Boxes always carry an `id`; within one event (one call for `toJSON`), a box written a second time becomes `{"type": "ref", "id": n}`. The box fields `freed` (freed) and `dead` (scope ended) appear only when `true`. `address` is a made-up address (different from the real one, but the same on every run).
- **`int` and `double` are not told apart by value** (`3` may be the `int` 3 or the `double` 3.0). Declared types are in `types` and in an array's `elemType`. Expression values (`value`) carry no type.
- Events of `break` and `continue` statements have no `value`.

`traceToJSON(trace, { env: false })` leaves out each event's `env` and `types`. With `env`, the size grows with events × variables (100,000 events can reach hundreds of MB).

## Known Limitations

Real gcc (`-std=c17`) and g++ (`-std=gnu++17`) accept the examples below, but this interpreter does not (`tests/library.test.js` checks that each example really fails; once one is supported, it is removed from this table). Examples go inside `main` (ones starting with `#include` or a declaration go before `main`, and ones containing `main` are whole programs).

### Syntax and headers

| Example | Language | What | Result |
|---|---|---|---|
| `void *p = &&end;\n    end: ;` | C, C++ | The address of a label `&&name` and `goto *p;` (GNU extensions; `goto` and labels work from 0.1.19, [ADR-049](adr/ADR-049-goto.md)) | Unsupported |
| `union U { int i; float f; };` | C, C++ | `union` | Unsupported |
| `int n = 3;\n    int a[n];` | C, C++ | Variable-length arrays | Unsupported |
| `struct S { int f : 3; };` | C, C++ | Bit-fields | Unsupported |
| `long double x = 1.0L;` | C, C++ | `long double` | Unsupported |
| `#include <inttypes.h>` | C | Headers: only 13 of the 29 in C17 — `stdio.h`, `stdlib.h`, `string.h`, `math.h`, `ctype.h`, `time.h`, `limits.h`, `stddef.h`, `stdbool.h`, `stdarg.h`, `stdint.h`, `stdatomic.h`, `assert.h` (`stdarg.h` from 0.1.2, `stdint.h` from 0.1.12, `stdatomic.h` from 0.1.18, `assert.h` from 0.1.21 ([ADR-051](adr/ADR-051-assert.md); also `<cassert>` in C++); 9 up to 0.1.1). Outside C17, `pthread.h` and `unistd.h` (`sleep` and `usleep`) from 0.1.18 | Unsupported |
| `struct A { int f(int n, ...) { return n; } };` | C++ | `...` in member functions, lambdas and function templates. Passing objects such as `string` through `...`. Overloading a variadic function ([ADR-032](adr/ADR-032-cpp-variadic-functions.md)). Plain functions with `...` work in C from 0.1.2 and in C++ from 0.1.3 (up to 0.1.2, C++ variadic functions and `<cstdarg>` are Unsupported; 0.1.0 said the number of arguments was wrong) | Unsupported |
| `#include <stdarg.h>\nvoid f(const char *s, ...) {\n    va_list ap;\n    va_start(ap, s);\n    vprintf(s, ap);\n    va_end(ap);\n}` | C | Functions taking a `va_list` (standard ones such as `vprintf`, and your own). Using a `va_list` other than as a local variable, and passing a struct through `...` (ADR-031) | Unsupported |
| `int x = 1;\n    char *c = (char *)&x;\n    return *c;` | C | Reading or writing through a pointer of a different type (`int` through `char *`) | Unsupported at run time |
| `int x = 1;\n    long n = (long)&x;` | C | Converting between pointers and integers | Unsupported at run time |
| `FILE *fp = fopen("a.txt", "r");` | C | File I/O (0.1.0 said `FILE` was undeclared) | Unsupported |
| `char s[] = "a,b";\n    char *t = strtok(s, ",");` | C | Standard functions not on the supported list (`strtok`, `sscanf`, `strtol` and others; see "Counting the standard library" below) | Unsupported |
| `#include <ctype.h>\nint main(void) { return isblank(32); }` | C | Standard functions not on the supported list (see "Counting the standard library" below; 0.1.0 reported `isblank` and others as undeclared) | Unsupported |
| `#include <math.h>\nint main(void) { return (int)sinf(1.0f); }` | C | Likewise: the `float` and `long double` versions in `math.h` (`sinf`, `sqrtf`, …), `acosh`, `erf` and others | Unsupported |
| `#include <list>` | C++ | Headers: `<list>`, `<array>`, `<fstream>`, `<random>`, `<tuple>`, `<bitset>` and others. Supported: `<iostream>`, `<string>`, `<vector>`, `<map>`, `<algorithm>`, `<utility>`, `<stdexcept>`, `<exception>`, `<queue>`, `<stack>`, `<set>`, `<functional>` (these four from 0.1.5), `<iterator>` (from 0.1.9), `<unordered_map>`, `<unordered_set>` (these two from 0.1.11; [ADR-040](adr/ADR-040-unordered-containers.md)), `<deque>` (from 0.1.14; [ADR-043](adr/ADR-043-deque.md)), `<numeric>` (from 0.1.16; [ADR-045](adr/ADR-045-algorithms-with-functions.md)), `<memory>` (from 0.1.17; [ADR-046](adr/ADR-046-smart-pointers.md)), `<iomanip>`, `<sstream>` (from 0.1.21; [ADR-052](adr/ADR-052-iomanip-sstream.md)) and the C++ names of the C headers (`<cstdio>` and so on; `<cstdint>` from 0.1.12) | Unsupported |
| `#include <iostream>\n#include <sstream>\nint main() { std::istringstream in("a,b"); in.ignore(2); return 0; }` | C++ | The parts of `<iomanip>` and `<sstream>` not yet available: the stream member functions `ignore`, `get`, `peek`, `setf`, `seekg` and others, flags such as `ios::fixed` and `ios::app`, the manipulators `quoted`, `setbase`, `ws` and `hexfloat`, manipulators on input (`cin >> hex`), and a `stringstream` as a data member, as a `vector` element or returned by value. Available: the manipulators `setw`, `setfill`, `setprecision`, `fixed`, `scientific`, `defaultfloat`, `left`, `right`, `internal`, `hex`, `dec`, `oct`, `boolalpha`, `showpoint`, `showpos`, `showbase`, `uppercase` (and their `no…` forms), `flush`; the member functions `precision`, `width`, `fill`, `str`, `eof`, `fail`, `good`, `clear`; `<<`, `>>` and `getline` (also with a delimiter). From 0.1.21 ([ADR-052](adr/ADR-052-iomanip-sstream.md); the whole headers were `Unsupported` up to 0.1.20) | Unsupported |
| `set<int> s = {1, 2};\n    auto r = s.equal_range(1);` | C++ | `equal_range` and `rbegin` of `set`, the return value of `insert`, and `swap`. `queue`, `stack`, `priority_queue` and `set` work from 0.1.5 ([ADR-034](adr/ADR-034-queue-stack-set.md); `Unsupported` up to 0.1.4). `find`, `begin`, `end`, `lower_bound`, `upper_bound` and `erase(it)` work from 0.1.9 ([ADR-038](adr/ADR-038-iterators.md)) | Unsupported |
| `bool desc(int a, int b) { return a > b; }\nint main() { priority_queue<int, vector<int>, bool (*)(int, int)> pq(desc); return 0; }` | C++ | Function pointers and comparison types with fields as the comparison of `priority_queue` and `set`, and constructing them with a comparison object (structs with `operator<` as elements and comparison types with `operator()` work; [ADR-036](adr/ADR-036-user-comparators.md). Up to 0.1.6 they are `Unsupported`. Lambdas as the comparison, `decltype(cmp)` constructed with `pq(cmp)`, work from 0.1.8; [ADR-037](adr/ADR-037-lambda-comparators.md)) | Unsupported |
| `map<int, int, greater<int>> m;` | C++ | `map<K, V, Cmp>` with a comparison type (`greater<K>` too; a misleading `CompileError` `wrong number of template arguments` up to 0.1.14). Keys of `map` may be numbers, strings, `pair`s and structures with `operator<` (`pair` and structure keys from 0.1.15; [ADR-044](adr/ADR-044-map-struct-keys.md)) | Unsupported |
| `unordered_set<int> s = {1, 2};\n    auto b = s.bucket(1);` | C++ | `bucket`, `bucket_size` and `max_load_factor` of `unordered_map` and `unordered_set`, `insert` and `emplace` of `unordered_map` (as for `map`), user-defined hash types (the third template argument), `unordered_multimap` and `unordered_multiset`. `unordered_map` and `unordered_set` work from 0.1.11 ([ADR-040](adr/ADR-040-unordered-containers.md); `Unsupported` up to 0.1.10) | Unsupported |
| `#include <shared_mutex>` | C++ | `shared_mutex`, `recursive_mutex`, `wait_for`, `shared_future`, `packaged_task`, `set_exception` of `promise`, `try_to_lock`, passing a member function to `thread`, `atomic<double>` (`<thread>`, `<mutex>`, `<atomic>`, `<chrono>`, `<condition_variable>`, `<future>` and `<system_error>` work from 0.1.18, [ADR-048](adr/ADR-048-threads.md)) | Unsupported |
| `pair<int, int> p(1, 2), q(3, 4);\n    p.swap(q);` | C++ | The member function `swap` of `pair`, `get<0>(p)`, `tuple`, and `pair p(1, 2);` without `< >` ([ADR-033](adr/ADR-033-pair.md); `pair` and `make_pair` work from 0.1.4; up to 0.1.3, using `pair` on its own is `Unsupported`) | Unsupported |
| `struct P { int x; int y; };\nP p = {1, 2};\nauto [a, b] = p;\nint main() { return a; }` | C++ | Structured binding declarations outside functions or with `static`, and `auto [a, b](p);` / `auto [a, b]{p};` (`auto [a, b] = p;` and `auto& [a, b] = p;` inside a function work; [ADR-035](adr/ADR-035-structured-binding-declarations.md). Up to 0.1.5 they are `Unsupported` inside functions too. For range-based `for`, see [ADR-029](adr/ADR-029-structured-bindings.md); in 0.1.0 they crash with an engine bug even there) | Unsupported |
| `struct Bag { int d[2]; };\nint *begin(Bag &b) { return b.d; }\nint *end(Bag &b) { return b.d + 2; }\nint main() { Bag b{}; for (int x : b) { } return 0; }` | C++ | Range-based `for` with non-member `begin(r)` and `end(r)` (classes with member functions `begin()` and `end()` work from 0.1.10; [ADR-039](adr/ADR-039-user-iterable.md)) | Unsupported |
| `struct A { enum Color { RED, GREEN }; };\nint main() { return 0; }` | C++ | `enum` inside a class (nested classes, `using` and `typedef` inside a class work from 0.1.10; [ADR-039](adr/ADR-039-user-iterable.md)) | Unsupported |
| `vector<int> v = {3, 1};\n    auto it = v.rbegin();` | C++ | Reverse iterators (`rbegin`, `rend`, `reverse_iterator`) and `insert` of a range or of `{ … }`. Storing `vector`, `string`, `map` and `set` iterators in variables works from 0.1.9 ([ADR-038](adr/ADR-038-iterators.md); `Unsupported` up to 0.1.8; with `auto`, 0.1.0 reported a type error). A `string` iterator used after characters are added is not detected as invalid | Unsupported |
| `#include <stdexcept>\nint main() { std::out_of_range e("bad"); return 0; }` | C++ | Making an exception object as a variable (`throw out_of_range("…")` and `catch` work; 0.1.0 reported a type error) | Unsupported |
| `vector<int> v;\n    v.shrink_to_fit();` | C++ | Member functions of `vector`, `string` and `map` not there yet (see "Counting the standard library" below; `emplace_back` works from 0.1.4; `reserve`, `capacity`, `erase`, `insert`, `begin`, `end` and others from 0.1.9) | Unsupported |
| `#include <algorithm>\n#include <vector>\nint main() { std::vector<int> v = {2, 1}; std::stable_sort(v.begin(), v.end()); return v[0]; }` | C++ | `<algorithm>` and `<numeric>` functions other than `sort`, `reverse`, `max`, `min`, `swap`, from 0.1.9 `find`, `count`, `max_element`, `min_element`, `lower_bound`, `upper_bound` and `binary_search` ([ADR-038](adr/ADR-038-iterators.md)), and from 0.1.16 `find_if`, `find_if_not`, `count_if`, `all_of`, `any_of`, `none_of`, `for_each`, `transform`, `remove_if`, `fill`, `copy`, `remove`, `unique`, `accumulate`, `iota`, `gcd` and `lcm` ([ADR-045](adr/ADR-045-algorithms-with-functions.md)) (for example `stable_sort`, `next_permutation`, `copy_if`). `max_element(…, cmp)` with a comparison, `transform` over two ranges and `back_inserter` are not supported yet either (0.1.0 reported `find` and others as undeclared; up to 0.1.8, `std::find_if` was reported as not a member of `std`) | Unsupported |
| `int x = 0;\n    auto f = [x]() mutable { return ++x; };` | C++ | `mutable` lambdas | Unsupported |
| `struct A { int a; };\nstruct B { int b; };\nstruct D : A, B { };` | C++ | Multiple inheritance | Unsupported |
| `template <typename... T> void f(T... xs) { }` | C++ | Variadic templates (0.1.0 said "non-type template parameters") | Unsupported |

Also not supported: `argc` / `argv`, headers of your own and multiple files, `static_assert`, file I/O (including `fstream`), reinterpreting bytes through a `union`, and `memset` with non-zero bytes into `int` and similar. The full supported range is the same as in the [README](../README.en.md).

### Counting the standard library

Standard-library names were taken from real gcc, g++ and gdb, passed to this interpreter one by one, and sorted by the message returned (`tests/tools/library-limits.mjs`; results in [tests/library-limits.json](../tests/library-limits.json); gcc 14.2.0).

| Target | Taken from | Supported | Reported as "not supported yet" | Reported as undeclared (misleading message) |
|---|---|---|---|---|
| C standard headers (the 29 in C17) | — | 13 (12 up to 0.1.20; added `assert.h`; 11 up to 0.1.17; added `stdatomic.h`; 10 up to 0.1.11; added `stdint.h`; 9 up to 0.1.1) | 16 | — |
| Functions of the supported headers | `gcc -std=c17 -aux-info` | 67 | 229 | 0 (171 in 0.1.0) |
| Member functions of `string`, `vector`, `map` | gdb `ptype` (plus template members such as `emplace_back` added by hand) | 48 (31 up to 0.1.8; `begin`, `end`, `find`, `erase`, `insert`, `reserve` and others added; 30 up to 0.1.3) | 48 | 0 |
| Functions of `<algorithm>`, `<numeric>`, `<string>`, `<utility>` (36 used in teaching material, listed by hand and checked with g++) | — | 32 (31 up to 0.1.16; `move` added; 17 up to 0.1.15; `find_if`, `accumulate` and others added; 10 up to 0.1.8; 9 up to 0.1.3) | 4 | 0 (22 in 0.1.0) |

Calling a name that exists in the real library (for C, the names taken from gcc; for C++, the main functions; `src/engine/std-names.js`) says "not supported yet" (from 0.1.1; [ADR-030](adr/ADR-030-engine-gaps.md)). 0.1.0 reported names that exist in the real library as undeclared.

### Execution

| Topic | Details |
|---|---|
| Evaluation order | Where the order is unspecified (`f() + g()`, function arguments), evaluation is left to right (real gcc evaluates arguments right to left; [ADR-003](adr/ADR-003-ast-and-trace.md)). Unsequenced modifications (`i = i++ + 1`) are compile errors only in the forms the static check can find |
| Type sizes | The same as gcc on x86-64 Linux (`int` 4, `long` 8, pointers 8 bytes; struct padding too) |
| Addresses | Made-up addresses (`%p` prints differ from the real ones but are the same on every run) |
| Fixed values | `rand()` follows the glibc sequence (same seed, same numbers as the real thing). `time()` returns a fixed value |
| Call depth | Deep recursion works, but past the shared core's limit the run stops with `StackOverflow` (real programs may go deeper) |
| Run length | Stops at `maxSteps` (default 100,000 events). The whole trace is kept in memory, so raising it uses a lot of memory |
| Output | Stdout bytes are decoded as UTF-8 (invalid bytes become replacement characters). Output to `cerr` is not in `output` |
| Concurrency | A run is synchronous to the end (`run` blocks until it returns). To keep a page responsive on long runs, call it inside a Web Worker |

## Versions and change log

Versions are `0.MINOR.PATCH`, counted separately from the CppVisualizer site releases and shared by C and C++ (there is one engine).

- **MINOR**: when a promised API, trace field or value JSON shape changes incompatibly
- **PATCH**: same shapes, but the trace for the same program changes (stopping points, error wording, newly supported constructs), including shared-core updates

Old versions are not patched (a bug fix is a new PATCH). The contents of a versioned URL never change.

### Change log

| Version | Date | Changes |
|---|---|---|
| 0.1.24 | 2026-12-31 | Fixed programs that real compilers accept but that gave a different answer or stopped ([ADR-054](adr/ADR-054-unseen-mismatches-2.md)). In C++ `b ? 'a' : 'b'` stays a character; in C `pow(1, infinity)` is 1. Now working: in C `~variable`, `#define TRUE`, brace elision in initializers and 12 more math functions such as `asin`; in C++ `vector<std::string> v{…}`, default arguments of reference parameters, template `operator<<`, `using namespace std;` inside a block, unnamed parameters and enum names as types. Nested functions, syntax errors caused by `#ifdef`, `auto v = {1, 2, 3}` and similar are reported as `… is not supported yet` |
| 0.1.23 | 2026-12-30 | Names and constructs that are not supported yet are no longer reported as if they were mistakes ([ADR-053](adr/ADR-053-unsupported-names.md)). Standard library names give `'clock_t' exists in C, but it is not supported yet`; macros that expand to statements, declarations or types, and constructs such as `enum class` and `static_assert`, also give `error.type` `'Unsupported'` (they used to give `CompileError` or `SyntaxError`). The messages for standard functions and member functions changed to `… exists in C++, but it is not supported yet`. Misspellings (`vectr<int>`, `v.psuh_back(1)`, `#include <iostrem>`) are no longer `Unsupported`. `using I = int;`, `constexpr`, `const int N = 5; int a[N];` (C++), `0b101`, `1'000'000`, `0x1.8p3` and `time_t` work |
| 0.1.22 | 2026-12-30 | A pointer-to-function variable (`thread t(fp, 5);`) or `&function` (`thread u(&f, 7);`) can be passed to `std::thread` and `std::async` (`internal-error` in 0.1.18–0.1.21) |
| 0.1.21 | 2026-12-29 | `assert` is available (`<assert.h>` in C, `<cassert>` in C++; [ADR-051](adr/ADR-051-assert.md); `Unsupported` up to 0.1.20). A failed assertion stops with `error.type` `'AssertionFailed'`. With `#define NDEBUG` before the header, the condition is not evaluated. `<iomanip>` and `<sstream>` are available ([ADR-052](adr/ADR-052-iomanip-sstream.md); `Unsupported` up to 0.1.20): the formatting manipulators (`setw` applies to the next value only, the others stay in effect), `stringstream`, `ostringstream`, `istringstream`, `getline` with a delimiter, `cin.eof()`, `fail()`, `clear()`, `cin >> bool` and `!cin`. Values in JSON gain `"type": "stringstream"`. Fixed valid programs that used to be rejected: in C, `typedef int bool;` (without `<stdbool.h>`, `bool`, `true` and `false` are ordinary names; `bool b;` without the header is now `unknown type name 'bool'`, as in gcc), a variable with the same name as a type (`node node = &s;`), `printf("%.*s", n, p)`, `strncpy` and `strncmp` on an array with no terminating `\0` (reads at most n characters), `printf` with many subscripted arguments; in C++, `vector<int> v{1, 2, 3};`, `unsigned(3)` and `long(x)`, `i < int(v.size())`, `for (auto &c : a) c = 1;` over an array with no values yet, and a user-defined `operator<<(ostream &, const vector<int> &)` |
| 0.1.20 | 2026-12-27 | When `find`, `count`, `lower_bound`, `upper_bound` or `binary_search` is given a value that cannot be compared with the elements, the English message now matches g++ (`no match for 'operator==' (operand types are 'std::__cxx11::basic_string<char>' and 'const int')`: types are spelled as inside the library, the value gets `const`, and the value comes first for `upper_bound` and `binary_search`; up to 0.1.19 it was `'std::string' and 'int'`). Using a pointer or reference to a `vector` element taken before the `vector` reallocated stops with `UndefinedBehavior:use-after-free` (up to 0.1.19 it read or wrote the current element). The value of an invalidated iterator, pointer or reference has `"invalid": true` and its `repr` is `(invalid)` (a `map` or `set` iterator to an erased element was `m.?` up to 0.1.19). Pointers and references to elements used across a `swap` are `Unsupported` ([ADR-050](adr/ADR-050-stale-vector-pointers.md)) |
| 0.1.19 | 2026-12-15 | Labels and `goto` work ([ADR-049](adr/ADR-049-goto.md); `Unsupported` up to 0.1.18). A `goto` can jump to a label in the block containing it or in an enclosing block (jumping from outside into a loop body or another block is `Unsupported`). In C, variables whose declarations were skipped by a forward jump exist without a value; in C++, a `goto` that skips an initialization is a `CompileError` with the g++ wording `jump to label`. Jumping back in C++ calls the destructors of objects created after the label. An undefined or duplicate label is a `CompileError` with the gcc wording, and an unused label gets the same notice as gcc. The address of a label `&&name` and `goto *p;` (GNU extensions) are `Unsupported`. Events of `goto` statements carry no value |
| 0.1.18 | 2026-12-14 | Threads with `std::thread` (`join`, `joinable`, `detach`, `vector<thread>`), `this_thread::sleep_for` (`<chrono>` durations and `100ms`), `mutex` (`lock`, `unlock`, `try_lock`, `lock_guard`, `unique_lock`) and `atomic<int>` and friends work ([ADR-048](adr/ADR-048-threads.md); `Unsupported` up to 0.1.17). Threads switch only where they stop (`join`, `sleep_for`, a `mutex` they cannot take, the end of a thread), in the order they were created (always the same order). `sleep_for` uses a virtual clock and does not really wait. Events in the trace of a program that creates threads carry `flow` and `flows`. A data race is `UndefinedBehavior:data-race` (at the same place as the real ThreadSanitizer), destroying a `thread` without `join` or `detach` is `UndefinedBehavior:terminate`, and a deadlock is `UndefinedBehavior:deadlock`. When `main` ends, detached threads end too, even if unfinished (with a notice). The value JSON gains `thread`, `mutex` and `lock`. Stage 2 of threads (addendum to ADR-048): `condition_variable` (`wait`, `notify_one`, `notify_all`; threads wake in the order they started waiting), `std::async`, `future`, `promise`, `scoped_lock`, `std::lock`, `defer_lock` and `std::move` of `thread` and `future` work (the value JSON gains `condition_variable`, `future` and `promise`). Joining a thread that cannot be joined and locking a `unique_lock` twice throw `std::system_error` as in the real library instead of stopping with an error that cannot be caught (when not caught, `error.type` is `std::system_error`; the stage 1 build reported `UndefinedBehavior:other`). Mistakes with `future` and `promise` throw `std::future_error`. A statement that discards the result of `async(f);` gets the same notice as g++ (`-Wunused-result`). When `sort` is given a comparison function with the wrong number of parameters, returning `void` or taking pointers, the English message now matches g++ (`too few arguments to function` and so on). Function pointer types in g++ messages are written `int (*)(int, int)` (two spaces up to 0.1.17). An uninitialized member read inside `operator<` of a `set` or `map` key is now named `b.y` (the variable being inserted) or `m[0].first.y` (an element already in the container); up to 0.1.17 it was `[0].y`. Stage 3 of threads (addendum to ADR-048): C's `<pthread.h>` (`pthread_create`, `pthread_join`, `pthread_detach`, `pthread_exit`; `lock`, `unlock` and `trylock` of `pthread_mutex_t`; `wait`, `signal` and `broadcast` of `pthread_cond_t`; attributes must be `NULL`), `sleep` and `usleep` from `<unistd.h>` (`usleep` only with `#define _DEFAULT_SOURCE`; without it, the same `implicit declaration of function 'usleep'` as gcc), and `<stdatomic.h>` (`atomic_int`, `_Atomic int`, `atomic_load`, `atomic_store`, `atomic_fetch_add`, …) work. Converting an 8-byte integer to a pointer, as in `(void *)(intptr_t)1`, and back works (`Unsupported` up to 0.1.17; using what it points to is `UndefinedBehavior:other`). Joining a thread again or joining a detached thread, unlocking a mutex you do not hold, destroying a locked mutex or a condition variable with waiting threads, and using an uninitialized mutex are `UndefinedBehavior:other` (the real library may return an error number). `pthread_mutex_trylock` on a mutex you already hold returns `16` (`EBUSY`), as POSIX says. When `main` ends, threads that were not joined get a notice |
| 0.1.17 | 2026-12-14 | Smart pointers `unique_ptr`, `shared_ptr` and `weak_ptr` (`<memory>`; `make_unique`, `make_shared`, `get`, `reset`, `release`, `use_count`, `lock`, `expired`) and `std::move` work ([ADR-046](adr/ADR-046-smart-pointers.md); `Unsupported` up to 0.1.16). The value is an ordinary pointer (the `{"type": "pointer"}` form), and the `label` of the HEAP box it points to carries `make_unique` or `make_shared` and `(use_count N)`. Automatic release (end of scope, assignment, `reset`, `vector` elements, class fields) happens at the same points and in the same order as the real library, and the destructor calls appear in the trace. Dereferencing an empty smart pointer, giving the same pointer to two smart pointers, `delete` on memory owned by a smart pointer and similar cases are `UndefinedBehavior`; copying a `unique_ptr` and similar mistakes are `CompileError` with the g++ wording. A `shared_ptr` cycle is reported as a leak. `unique_ptr<T[]>`, deleters, `swap`, smart pointers as elements of `map` and other containers, and `move` of class objects are `Unsupported`. `p->size()` through a pointer to `string`, `vector` and so on, and `new string("ab")`, are no longer a misleading `CompileError`. When a class with a destructor is stored in a `vector`, `deque`, `queue` or `stack`, the element destructors are called at the same points and in the same order as the real library ([ADR-047](adr/ADR-047-container-element-destructors.md); not called up to 0.1.16). `vector<C> v(n)` and `v.resize(n)` call the default constructor for each element (not called up to 0.1.16), and `x` in `for (C x : v)` is destroyed at the end of each iteration. A class with a destructor as a `map` value is `Unsupported` |
| 0.1.16 | 2026-12-14 | The algorithms that take a function, `find_if`, `find_if_not`, `count_if`, `all_of`, `any_of`, `none_of`, `for_each`, `transform` and `remove_if`, plus `fill`, `copy`, `remove` and `unique`, and `accumulate`, `iota`, `gcd` and `lcm` from `<numeric>` work ([ADR-045](adr/ADR-045-algorithms-with-functions.md); `Unsupported` up to 0.1.15). The lambda, function or function object passed is called in the same order and the same number of times as libstdc++ (the trace shows the same calls). Strings moved by `remove`, `remove_if` and `unique` become empty (as in the real library). `accumulate` adds in the type of the initial value. Overlapping `copy`, overflow in `lcm` and similar cases are `UndefinedBehavior`. The `::` prefix (`::toupper`) is now `Unsupported` instead of a misleading `SyntaxError` |
| 0.1.15 | 2026-12-14 | `pair`s and structures with `operator<` can be keys of `map` ([ADR-044](adr/ADR-044-map-struct-keys.md); `Unsupported` up to 0.1.14). `pair`s compare by `first`, then `second`. For structure keys, `operator<` is called the same number of times and in the same order as the real `std::map` (the trace shows the same calls). A structure key without `operator<` is a `CompileError` matching g++ where it is used. Keys can be written in braces as `m[{1, 2}]` (`Unsupported` up to 0.1.14). The value JSON has the same form as `map`, with `pair` or structure values as keys. `map<K, V, Cmp>` is now `Unsupported` instead of a misleading `CompileError` |
| 0.1.14 | 2026-12-14 | `deque` works ([ADR-043](adr/ADR-043-deque.md); `Unsupported` up to 0.1.13). Apart from `push_front`, `pop_front` and `emplace_front`, it is used like `vector`. References and pointers taken before adding at the front still refer to the same elements (as in the real library). Using an invalidated iterator or a reference to a removed element is `UndefinedBehavior` (stopped where `-D_GLIBCXX_DEBUG` stops). The JSON of the value has the same shape as `vector`, with `class` such as `deque<int>`. `vector<int> w(v.begin(), v.end())` (construction from an iterator range) now works instead of a wrong `CompileError`. `v == w` (comparing `vector`s) is now `Unsupported` instead of a wrong `CompileError` |
| 0.1.13 | 2026-12-14 | `multiset` works ([ADR-042](adr/ADR-042-multiset.md); `Unsupported` up to 0.1.12). Equal values are inserted after the existing equal values as in libstdc++ (user comparisons are called in the same order as the real library). `count(x)` gives the number of equal values, `erase(x)` removes all of them, and `insert` returns an iterator to the inserted element. The value JSON has the same form as `set`, with `class` such as `multiset<int>`. Iterators tell equal elements apart (only an iterator to the element removed with `erase(it)` gives `UndefinedBehavior`). `auto r = s.insert(x);` for `set` is now `Unsupported` instead of a misleading `CompileError` |
| 0.1.12 | 2026-12-14 | `size_t`, `ptrdiff_t` and the `<stdint.h>` types (`<cstdint>` too in C++) such as `int32_t`, `uint8_t` and `int64_t`, with macros such as `INT32_MAX` and `SIZE_MAX`, work ([ADR-041](adr/ADR-041-standard-typedefs.md); up to 0.1.11, `size_t` was a `SyntaxError` `two or more data types in declaration specifiers` and `<stdint.h>` was `Unsupported`). Which header makes which name available matches gcc and g++ (in C++, `<iostream>` alone gives `size_t` and `int32_t`, while `std::int32_t` needs `<cstdint>`). The `type` in the value JSON is the underlying type (`unsigned long` for `size_t`). C++ `string::npos` and `std::string::npos` work too (a misleading `SyntaxError` up to 0.1.11) |
| 0.1.11 | 2026-12-14 | `unordered_map` and `unordered_set` work ([ADR-040](adr/ADR-040-unordered-containers.md); `Unsupported` up to 0.1.10). The order of a range-based `for` and `bucket_count()` match libstdc++ (its hashes, bucket growth and insertion positions are reproduced). The value JSON has the same form as `map` and `set`, with `class` such as `unordered_map<string, int>` and the elements in the real order. The member functions are those of `map` and `set` plus `bucket_count`, `load_factor`, `reserve` and `rehash`. Iterators only go forward (`--it` is a `CompileError`, `prev` an `UndefinedBehavior`). Using an iterator taken before the bucket count grew (rehash) is an `UndefinedBehavior` with the `-D_GLIBCXX_DEBUG` wording. The English `CompileError` for receiving a `map` element as a wrong type now names it `'std::pair<const int, int>'` as g++ does |
| 0.1.10 | 2026-12-13 | Your own classes with member functions `begin()` and `end()` can be used in range-based `for` (the iterator can be an iterator class written inside the class, a pointer or a `vector` iterator; `begin()`, `end()`, `operator!=`, `operator*` and `operator++` are called in the same order as g++ and appear in the trace; [ADR-039](adr/ADR-039-user-iterable.md); 0.1.9 gives `CompileError`). Unary `operator*` and `operator->`, nested classes (type names such as `Range::Iter`), `using` and `typedef` inside a class, and `auto` return types work too. Assigning to the result of a function returning a `const` reference is now a `CompileError` (0.1.9 accepted it). The English `CompileError` messages for C++ conversions between pointers and integers and for using a `void` value now use the g++ wording. `enum` inside a class gives `Unsupported` instead of a wrong syntax error |
| 0.1.9 | 2026-12-13 | Iterators of `vector`, `string`, `map` and `set` can be stored in variables and used (`*it`, `it->first`, `++it`, `it + n`, `it2 - it1`, `v.erase(it)`, `v.insert(it, x)`, `m.find(k)`, `s.lower_bound(x)`, `v.reserve(n)`, `v.capacity()`, `find`, `count`, `max_element`, `min_element`, `lower_bound`, `upper_bound` and `binary_search` of `<algorithm>`, and `distance`, `next`, `prev` and `advance` of `<iterator>`; [ADR-038](adr/ADR-038-iterators.md); 0.1.8 gives `Unsupported`). Dereferencing `end()`, using an iterator invalidated by `push_back` and the like, and comparing iterators of different containers give an `UndefinedBehavior` with the `-D_GLIBCXX_DEBUG` wording (capacity grows as in libstdc++). The `iterator` value JSON gains the container it points into (`target`). `std::find_if` and the like, which were reported as not a member of `std`, now give `Unsupported`. Some traces differ from 0.1.8 (outputs and the number of stops do not): `v.begin()` and the like are evaluated as values (so building a `priority_queue` or `set` from a range adds events), and pointers and references to a `vector` element now have the element as `target` and `key` |
| 0.1.8 | 2026-12-13 | Lambdas work as the comparison of `priority_queue` and `set` (`decltype(cmp)` of `auto cmp = [](…) { … };`), constructed by passing the lambda, as in `pq(cmp)` and `s(cmp)` ([ADR-037](adr/ADR-037-lambda-comparators.md); 0.1.7 gives `Unsupported`). The lambda is called the same number of times and in the same order as the real library, and appears in the trace. The `class` of the value JSON is written as `priority_queue<int, vector<int>, decltype(cmp)>`. Constructing one without passing the lambda gives a `CompileError` with the same message as g++ |
| 0.1.7 | 2026-12-13 | `priority_queue` and `set` accept structs with `operator<` as elements (`operator>` for `greater`) and comparison types with `operator()` ([ADR-036](adr/ADR-036-user-comparators.md); 0.1.6 gives `Unsupported`). The comparison is called the same number of times and in the same order as the real library, and appears in the trace (`set` compares along the same red-black tree as libstdc++). The `class` of the value JSON names the comparison type, as in `set<string, ByLen>`. `pq.emplace(Node{3, 5})` (one value of the same type for a struct without constructors) was a `CompileError`; fixed. `decltype` and a braced subscript (`m[{1, 2}]`) are now `Unsupported` instead of a `CompileError` (syntax error) |
| 0.1.6 | 2026-12-13 | Structured binding declarations outside range-based `for` (`auto [q, r] = divmod(17, 5);`, `auto& [a, b] = p;`, `const auto& [k, v] = f();`, inside functions) work ([ADR-035](adr/ADR-035-structured-binding-declarations.md); 0.1.5 gives `Unsupported`). A declaration with three nested templates such as `vector<vector<pair<int, int>>>` was misread as an expression and reported as an error; fixed |
| 0.1.5 | 2026-12-13 | `queue`, `stack`, `priority_queue` (`less`, `greater`) and `set` work (`<queue>`, `<stack>`, `<set>`, `<functional>`; [ADR-034](adr/ADR-034-queue-stack-set.md); `Unsupported` in 0.1.4). Their value JSON has the same shape as `vector` (`{"type": "list", …}`). A braced list in a range-based `for` (`for (int x : {1, 2})`) is reported as `Unsupported` instead of a syntax error |
| 0.1.4 | 2026-12-13 | `pair` (`make_pair`, comparisons, `sort` without a comparison function), `{ }` inside expressions (`return {a, b};`, `v.push_back({x, y})`, `p = {1, 2}`, `f({1, 2})`) and `v.emplace_back(…)` work ([ADR-033](adr/ADR-033-pair.md); 0.1.3 gives `Unsupported`, and a syntax error for `{ }` inside expressions). The value JSON of a `pair` has the same shape as a struct (`{"type": "struct", …}`, type name `pair<int, int>`) |
| 0.1.3 | 2026-12-12 | C++ variadic functions (`...` in plain functions, `<cstdarg>`) work ([ADR-032](adr/ADR-032-cpp-variadic-functions.md); 0.1.2 gives `Unsupported`). The value JSON has the same shapes as in C |
| 0.1.2 | 2026-12-12 | C variadic functions (`...`, `<stdarg.h>`) work ([ADR-031](adr/ADR-031-variadic-functions.md); 0.1.1 gives `Unsupported`). The value JSON has the variable `...` and `va_list` pointers (same shapes as other pointers and arrays) |
| 0.1.1 | 2026-12-12 | Engine gaps fixed ([ADR-029](adr/ADR-029-structured-bindings.md), [ADR-030](adr/ADR-030-engine-gaps.md)): structured bindings in range-based `for` (`for (auto& [k, v] : m)`) work (0.1.0 gave an `internal-error`). Standard functions that exist in the real library (`isblank`, `find`, …), `auto it = v.begin();`, exception objects as variables, `FILE`, variadic functions and variadic templates give `Unsupported` instead of "undeclared" or a type error. Writing a map key (`p.first = …`) is a `CompileError` with the g++ wording. The API, trace fields and value JSON shapes are unchanged |
| 0.1.0 | 2026-12-12 | First release. Shared core `multilang-core-2026.12.08` |
