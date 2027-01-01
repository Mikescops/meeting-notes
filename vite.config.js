import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// relative paths: works at the root of a domain and under /meeting-notes/ on GitHub Pages
export default defineConfig({ base: "./", plugins: [react()] });
