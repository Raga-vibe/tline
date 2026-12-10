import { createServer } from "node:http";
import { handle } from "./app.js";

const PORT = Number(process.env.PORT ?? 8787);
createServer(handle).listen(PORT, () => console.log(`TLine on http://localhost:${PORT}`));
