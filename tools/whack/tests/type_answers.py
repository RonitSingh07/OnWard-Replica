"""Runs a command in a pseudo-terminal and types an answer each time the prompt appears."""
import json, os, pty, select, sys, time
answers = json.loads(sys.argv[1])
pid, fd = pty.fork()
if pid == 0:
    os.execvp(sys.argv[2], sys.argv[2:])
out, seen, end = b'', 0, time.time() + 15
while time.time() < end:
    ready, _, _ = select.select([fd], [], [], 0.2)
    if ready:
        try:
            chunk = os.read(fd, 4096)
        except OSError:
            break
        if not chunk:
            break
        out += chunk
    prompts = out.count(b' > ')
    if prompts > seen and answers and not ready:
        os.write(fd, (answers.pop(0) + '\n').encode())
        seen = prompts
sys.stdout.buffer.write(out)
sys.stdout.flush()
if time.time() >= end:
    os.kill(pid, 9)
    sys.exit(99)
_, status = os.waitpid(pid, 0)
sys.exit(os.WEXITSTATUS(status))
