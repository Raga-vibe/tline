// Prints a fresh devnet keypair for SOLANA_RECEIPT_SECRET. Never commit the output.
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
const kp = await Keypair.generate();
const secret = (kp as any).secretKey as Uint8Array;
console.log(`Public key: ${kp.publicKey.toBase58()}`);
console.log(`SOLANA_RECEIPT_SECRET=${bs58.encode(secret)}`);
console.log("Fund it: https://faucet.solana.com (devnet)");
