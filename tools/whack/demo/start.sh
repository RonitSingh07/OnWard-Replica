#!/usr/bin/env bash
# Builds a fresh practice repository with the hooks on. Usage: bash demo/start.sh [folder]
set -euo pipefail
tool="$(cd "$(dirname "$0")/.." && pwd)"
target="${1:-$HOME/whack-demo}"
if [ -e "$target" ]; then echo "$target already exists. Delete it or give another folder name." >&2; exit 1; fi
mkdir -p "$target/src" "$target/web" && cd "$target"
git init -q -b main
git config user.name >/dev/null || git config user.name 'Demo'
git config user.email >/dev/null || git config user.email 'demo@example.com'

cat > PROBLEM_STATEMENT.md <<'T'
Students who share a flat argue about money because payments between them are never recorded.
Build a wallet that records each payment and settles the ledger.
T
cat > package.json <<'T'
{ "name": "flatpay", "private": true, "type": "module", "scripts": { "start": "node src/index.js" }, "dependencies": { "express": "^5.0.0", "zod": "^4.0.0" } }
T
cat > src/index.js <<'T'
import express from 'express';
import transfers from './transfers.js';

const app = express();
app.use('/api/transfers', transfers);
app.listen(3000);
T
cat > src/transfers.js <<'T'
/** Moves money between two wallets and records it in the ledger. */
import { Router } from 'express';
import { z } from 'zod';
import { debitWallet, creditWallet, recordLedger } from './wallet.js';

const Payment = z.object({ from: z.string(), to: z.string(), amount: z.number() });
const router = Router();
router.post('/', async (req, res) => {
  Payment.parse(req.body);
  await debitWallet(req.body.from, req.body.amount);
  await creditWallet(req.body.to, req.body.amount);
  const entry = await recordLedger(req.body, 'pending');
  res.json({ entry, status: 'completed' });
});

export default router;
T
cat > src/wallet.js <<'T'
/** Keeps wallet balances and the list of past payments. */
const wallets = new Map();

export async function debitWallet(id, amount) {
  const wallet = wallets.get(id);
  wallet.balance -= amount;
}

export async function creditWallet(id, amount) {
  const wallet = wallets.get(id);
  wallet.balance += amount;
}

export async function recordLedger(payment, status) {
  return { ...payment, status };
}
T
echo 'body { color: black; }' > web/theme.css
printf '# Flatpay\n\nMade by our team for wHACKiest.\n' > README.md
node "$tool/bin/whack.js" init >/dev/null 2>&1
# For the demo only: prepared changes, and no editor after approving in the terminal.
git config core.editor true
git config alias.demo "!bash '$tool/demo/stage.sh'"
git add -A
WHACK_SKIP=1 git commit -q -m 'whack: start flatpay'
echo "Ready. Next: cd $target && git demo 1"
