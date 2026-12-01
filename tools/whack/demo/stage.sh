#!/usr/bin/env bash
# Makes and stages one prepared change. Usage, inside the practice repository: git demo 1
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
edit() { node -e 'const fs=require("fs");const[,f,a,b]=process.argv;const s=fs.readFileSync(f,"utf8");if(!s.includes(a))process.exit(3);fs.writeFileSync(f,s.replace(a,b))' "$@"; }
case "${1:-}" in
  1) edit src/wallet.js '  wallet.balance -= amount;' $'  if (!wallet) return null;\n  wallet.balance -= amount;'
     echo 'Staged a bug fix. Run: git commit' ;;
  2) printf 'export function splitBill(total, people) {\n  const share = Math.round(total / people.length);\n  return people.map((person) => ({ person, share }));\n}\n' > src/splitBill.js
     echo 'Staged a new feature. Run: git commit -m "stuff"' ;;
  3) edit src/wallet.js '  wallet.balance += amount;' $'  if (!wallet) return null;\n  wallet.balance += amount;'
     printf 'body {\n  color: navy;\n  background: white;\n}\n.page {\n  display: grid;\n  gap: 16px;\n}\n' > web/theme.css
     echo 'Staged a bug fix AND a design change. Run: git commit, press s, then: git whack split' ;;
  *) echo 'Use: git demo 1, git demo 2 or git demo 3' >&2; exit 1 ;;
esac
git add -A
