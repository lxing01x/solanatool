const express = require('express');
const path = require('path');
const { Connection, Keypair, PublicKey, Transaction } = require('@solana/web3.js');
const { TOKEN_PROGRAM_ID, createCloseAccountInstruction } = require('@solana/spl-token');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const DEFAULT_RPC = 'https://solana-rpc.publicnode.com';
const RPC_URL = process.env.SOLANA_RPC_URL || DEFAULT_RPC;
const connection = new Connection(RPC_URL, {
  commitment: 'confirmed',
  fetch: globalThis.fetch,
});
console.log(`Using RPC: ${RPC_URL}`);

app.post('/api/query-tokens', async (req, res) => {
  try {
    const { privateKey } = req.body;
    if (!privateKey) {
      return res.status(400).json({ error: '请提供私钥' });
    }

    let keypair;
    try {
      const secretKey = JSON.parse(privateKey);
      keypair = Keypair.fromSecretKey(Uint8Array.from(secretKey));
    } catch {
      try {
        const bs58 = require('bs58');
        keypair = Keypair.fromSecretKey(bs58.decode(privateKey));
      } catch {
        return res.status(400).json({ error: '私钥格式无效，支持JSON数组或Base58格式' });
      }
    }

    const owner = keypair.publicKey;
    const tokenAccounts = await connection.getParsedTokenAccountsByOwner(owner, {
      programId: TOKEN_PROGRAM_ID,
    });

    const accounts = tokenAccounts.value.map((item) => {
      const info = item.account.data.parsed.info;
      return {
        address: item.pubkey.toBase58(),
        mint: info.mint,
        balance: info.tokenAmount.uiAmount,
        decimals: info.tokenAmount.decimals,
        rawAmount: info.tokenAmount.amount,
      };
    });

    res.json({ owner: owner.toBase58(), accounts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/close-accounts', async (req, res) => {
  try {
    const { privateKey, accounts } = req.body;
    if (!privateKey || !accounts || !accounts.length) {
      return res.status(400).json({ error: '请提供私钥和要关闭的账号列表' });
    }
    if (accounts.length > 10) {
      return res.status(400).json({ error: '单笔交易最多关闭10个账号' });
    }

    let keypair;
    try {
      const secretKey = JSON.parse(privateKey);
      keypair = Keypair.fromSecretKey(Uint8Array.from(secretKey));
    } catch {
      try {
        const bs58 = require('bs58');
        keypair = Keypair.fromSecretKey(bs58.decode(privateKey));
      } catch {
        return res.status(400).json({ error: '私钥格式无效' });
      }
    }

    const owner = keypair.publicKey;
    const transaction = new Transaction();

    for (const accountAddress of accounts) {
      const accountPubkey = new PublicKey(accountAddress);
      transaction.add(
        createCloseAccountInstruction(accountPubkey, owner, owner)
      );
    }

    const { blockhash } = await connection.getLatestBlockhash();
    transaction.recentBlockhash = blockhash;
    transaction.feePayer = owner;
    transaction.sign(keypair);

    const signature = await connection.sendRawTransaction(transaction.serialize());
    await connection.confirmTransaction(signature, 'confirmed');

    res.json({ success: true, signature });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
