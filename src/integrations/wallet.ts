/**
 * Read a wallet's SPL token balances straight from Solana mainnet (read-only RPC).
 * No signing, no funds: the owner address is the only input.
 */
const RPC = process.env.SOLANA_MAINNET_RPC || "https://api.mainnet-beta.solana.com";
const PROGRAMS = [
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // SPL Token
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // Token-2022
];

export interface Holding {
  mint: string;
  amount: number; // UI amount (decimals applied)
  decimals: number;
}

type Fetch = typeof fetch;

export async function walletHoldings(owner: string, fetchImpl: Fetch = fetch, rpc = RPC): Promise<Holding[]> {
  const byMint = new Map<string, Holding>();
  for (const programId of PROGRAMS) {
    const res = await fetchImpl(rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner",
        params: [owner, { programId }, { encoding: "jsonParsed", commitment: "confirmed" }],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Solana RPC ${res.status}`);
    const j: any = await res.json();
    if (j.error) throw new Error(`Solana RPC: ${j.error.message ?? "error"}`);
    for (const acc of j.result?.value ?? []) {
      const info = acc?.account?.data?.parsed?.info;
      const amt = Number(info?.tokenAmount?.uiAmountString ?? info?.tokenAmount?.uiAmount ?? 0);
      if (!info?.mint || !(amt > 0)) continue;
      const prev = byMint.get(info.mint);
      byMint.set(info.mint, { mint: info.mint, amount: (prev?.amount ?? 0) + amt, decimals: info.tokenAmount.decimals ?? 0 });
    }
  }
  return [...byMint.values()];
}
