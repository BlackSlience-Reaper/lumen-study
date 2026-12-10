---
name: computing
description: Computer science and programming: languages, data structures, algorithms, systems, networking, databases, software design.
---
# Computing

Refines the method for computing: the machine's simple, exact behaviour is the unconditional truth; every abstraction is motivated by a problem with the level below. The method wins any conflict.

## Assess

- Find their **notional machine**: what they believe happens when code runs. Ask them to trace short code by hand and predict the output; reading ability comes before writing ability.
- Misconception signatures: assignment read as mathematical equality (`a = b` then `b = 3` changes `a`); variables holding several values over time at once; references versus copies (mutating a list passed to a function); the computer "understands intent"; loops that run "until it makes sense"; recursion as magic, with no stack picture; `print` confused with `return`; off-by-one boundaries; big-O read as running time in seconds.
- Distinguish syntax fluency from problem decomposition: give a small problem in words and ask for a plan before any code.
- For systems topics, check the layers they can name and where their picture stops (memory, processes, network packets, disk).

## Teach

- Unconditional truths: a program is executed one step at a time, exactly as written; memory is numbered cells that hold values; a function call pushes a frame; all communication between computers is sending packets. Build abstractions on top and say what each hides.
- Motivate each abstraction by the pain without it: functions by copy-pasted code, data structures by a slow operation, version control by losing work, indexes by a slow query.
- Trace state explicitly: draw variable tables, memory boxes and arrows, call stacks. Let the learner predict before running.
- Use the smallest runnable example that shows the idea, then vary one thing at a time.
- Treat debugging as a skill to teach: form a hypothesis, make the smallest test that would refute it, observe.

## Practice

- Use reading items (predict the output, find the bug, what does this return) as well as writing items, and Parsons problems (reorder lines) for novices.
- Pose problems with clear specifications and edge cases. Ask for test cases before the code.
- For algorithms, ask for the idea in words, a hand trace on a small input, correctness reasoning, then complexity.
- Review code for clarity as well as correctness, but fix one thing at a time; don't bury the key bug under style notes.
