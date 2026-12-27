"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fs_1 = __importDefault(require("fs"));
async function main() {
    const env = fs_1.default.readFileSync('.env', 'utf8');
    for (const l of env.split(/\r?\n/)) {
        const m = l.match(/^([A-Z0-9_]+)=(.*)$/);
        if (m && !process.env[m[1]])
            process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
    const { ensureGenreRegistry } = await Promise.resolve().then(() => __importStar(require('../lib/genreStore')));
    await ensureGenreRegistry(true);
    const llm = (await Promise.resolve().then(() => __importStar(require('../lib/llm'))));
    const orig = llm.llmChat;
    llm.llmChat = (o) => orig({ ...o, model: 'openai/gpt-oss-120b', only: true, maxTokens: Math.min(o.maxTokens ?? 1200, 6000) });
    llm.llmTakesBigBatches = async () => false;
    const gen = await Promise.resolve().then(() => __importStar(require('../lib/commentGen')));
    const r = await gen.regenerateCategoryProducts(['dixaly', 'vidquel']);
    console.log('RESULT', JSON.stringify(r));
    const { pool } = await Promise.resolve().then(() => __importStar(require('../lib/db')));
    await pool.end();
}
main().catch((e) => { console.error('FATAL', e); process.exit(1); });
