import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import type { Verdict } from "../core/types.js";

/**
 * Writes a compact verdict receipt to Solana (devnet by default) via the Memo program.
 * Anyone can re-derive the hash from the published verdict JSON and match it onchain.
 */
const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export interface Receipt {
  status: "written" | "skipped" | "failed";
  signature?: string;
  cluster: string;
  explorer?: string;
  memo: string;
  error?: string;
}

export function memoFor(v: Verdict): string {
  return JSON.stringify({
    app: "tline",
    v: 1,
    mint: v.mint,
    st: v.status === "PRICED" ? "P" : "U",
    hc: v.haircut,
    ltv: v.maxLtv,
    pos: v.positionUsd,
    h: v.hash,
  });
}

async function loadKeypair(): Promise<Keypair | null> {
  const s = process.env.SOLANA_RECEIPT_SECRET;
  if (!s) return null;
  try {
    const bytes = s.trim().startsWith("[") ? Uint8Array.from(JSON.parse(s)) : bs58.decode(s.trim());
    return await Keypair.fromSecretKey(bytes);
  } catch {
    return null;
  }
}

// Vercel stops the function at 60s; a receipt must never hold the verdict past that.
const RECEIPT_TIMEOUT_MS = Number(process.env.RECEIPT_TIMEOUT_MS) || 20_000;

const written = new Map<string, Receipt>(); // hash -> receipt: never write the same verdict twice

export async function writeReceipt(v: Verdict): Promise<Receipt> {
  // `||`, not `??`: a blank line copied from .env.example must fall back, not become "".
  const cluster = process.env.SOLANA_CLUSTER || "devnet";
  const memo = memoFor(v);
  const prior = written.get(v.hash);
  if (prior) return prior;

  const kp = await loadKeypair();
  if (!kp) return { status: "skipped", cluster, memo, error: "SOLANA_RECEIPT_SECRET not set" };

  const rpc = process.env.SOLANA_RPC_URL || `https://api.${cluster}.solana.com`;
  try {
    const conn = new Connection(rpc, "confirmed");
    const ix = new TransactionInstruction({ keys: [{ pubkey: kp.publicKey, isSigner: true, isWritable: false }], programId: MEMO, data: Buffer.from(memo, "utf8") });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sig = await Promise.race([
      sendAndConfirmTransaction(conn, new Transaction().add(ix), [kp], { commitment: "confirmed" }),
      new Promise<never>((_, rej) => (timer = setTimeout(() => rej(new Error(`not confirmed within ${RECEIPT_TIMEOUT_MS / 1000}s`)), RECEIPT_TIMEOUT_MS))),
    ]).finally(() => clearTimeout(timer));
    const r: Receipt = {
      status: "written",
      signature: sig,
      cluster,
      memo,
      explorer: `https://explorer.solana.com/tx/${sig}${cluster === "mainnet-beta" ? "" : `?cluster=${cluster}`}`,
    };
    written.set(v.hash, r);
    return r;
  } catch (e: any) {
    return { status: "failed", cluster, memo, error: String(e?.message ?? e).slice(0, 200) };
  }
}
