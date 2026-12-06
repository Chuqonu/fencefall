# Fencefall Cloudflare Workers + KV 多端云同步部署指南

零第三方依赖，支持 **Cloudflare KV**（默认）或 **Cloudflare D1**（强一致、免费 10 万写/天，绑定 `SYNC_DB` 即自动切换）。

## 方式一：Cloudflare 网页控制台零命令行部署（3 分钟）

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → 左侧 **Workers & Pages** → **KV** → **Create a namespace**，名称填 `FENCEFALL_SYNC_KV`。
2. 左侧 **Workers & Pages** → **Create** → **Create Worker**，名称填 `fencefall-sync` → 点击 **Deploy** → 点击 **Edit code**，把本目录 [index.js](./index.js) 的全部代码粘贴覆盖后点击 **Deploy**。
3. 回到该 Worker 的 **Settings** → **Bindings** → **Add binding** → 选 **KV Namespace**：
   - Variable name 填 `SYNC_KV`
   - KV namespace 选刚才建的 `FENCEFALL_SYNC_KV`
   - 点击 **Save**。
4. 浏览器访问 `https://fencefall-sync.<你的子域>.workers.dev/api/health`，看到 `{"ok":true,"service":"fencefall-sync","storage":"kv","version":1}` 即部署成功！
5. 打开游戏 → **账号与同步** → **Cloudflare 云同步** → 填入你的 Worker 地址 + 账号名 + 4~16 位 PIN 码即可全自动多端同步（也可以把 Worker 地址直接写进 `src/cloud-sync.js` 的 `DEFAULT_CF_WORKER_URL` 里免填）。

## 方式二：Wrangler CLI 一键部署（1 分钟）

```bash
cd cloud-worker
npx wrangler login
npx wrangler kv namespace create SYNC_KV
# 把返回的 id 填到 wrangler.toml 的 id = "..." 中
npx wrangler deploy
```

> 可选：如需自定义签名密钥，可执行 `npx wrangler secret put AUTH_SECRET`（不设时 Worker 会在首次启动自动生成高强度随机密钥并存入 KV）。
