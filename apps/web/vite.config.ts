import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	plugins: [react()],
	resolve: { dedupe: ["lav-css"] },
	server: {
		// API は別プロセス (pnpm api) で動かし、/api をそこへ中継する
		proxy: { "/api": "http://127.0.0.1:8787" },
	},
});
