// Foot Life 2026 - Rubika bot on Cloudflare Workers + D1
// Secret لازم در کلادفلر: BOT_TOKEN
const ADMIN = "@mehrad1300fr";
const MIN_SQUAD = 8, MIN_LEAGUE = 5;
const PRIZE = { win: 15, draw: 10, loss: 5 };

const MENU = [
  [["squad", "⚽ چینش بازیکن‌ها"], ["transfers", "🔄 نقل و انتقالات"]],
  [["upgrade", "⬆️ ارتقای باشگاه"], ["info", "📋 اطلاعات باشگاه"]],
  [["vip", "⭐ VIP Market"], ["table", "📊 جدول لیگ"]],
  [["league", "🏆 لیگ"], ["builder", "🛠 سازنده ربات"]],
  [["leave", "🔙 خروج از باشگاه"]],
];

const SEED = [
  ["بوندسلیگا", "GER", [["بایرن مونیخ", 1], ["دورتموند", 1], ["بایرلورکوزن", 0], ["لایپزیگ", 0], ["فرانکفورت", 0]]],
  ["عربستان", "KSA", [["الهلال", 1], ["النصر", 1], ["الاتحاد", 1], ["الاهلی", 1], ["القادسیه", 1]]],
  ["لالیگا", "ESP", [["رئال مادرید", 1], ["بارسلونا", 1], ["اتلتیکو", 1], ["اتلتیک بیلبائو", 1], ["ویارئال", 1]]],
  ["انگلیس", "ENG", [["منچسترسیتی", 1], ["لیورپول", 1], ["آرسنال", 1], ["منچستریونایتد", 1], ["چلسی", 1]]],
  ["سری‌آ", "ITA", [["اینتر", 1], ["یوونتوس", 1], ["میلان", 1], ["ناپولی", 1], ["آتالانتا", 0]]],
  ["ایران", "IRN", [["تراکتور", 1], ["استقلال", 1], ["سپاهان", 1], ["پرسپولیس", 1]]],
  ["فرانسه", "FRA", [["پاریس سن ژرمن", 1], ["موناکو", 0], ["اف‌سی پاریس", 0], ["مارسی", 0], ["نیوکاسل", 1]]],
];
const VIP = new Set(["بایرن مونیخ", "رئال مادرید", "بارسلونا", "منچسترسیتی", "لیورپول", "پاریس سن ژرمن", "الهلال"]);

// ---------------- DB
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS users(user_id TEXT PRIMARY KEY, name TEXT, username TEXT, team_code TEXT)",
  "CREATE TABLE IF NOT EXISTS leagues(id INTEGER PRIMARY KEY, name TEXT UNIQUE)",
  "CREATE TABLE IF NOT EXISTS teams(code TEXT PRIMARY KEY, name TEXT, league TEXT, reserved INTEGER DEFAULT 0, budget INTEGER, is_vip INTEGER DEFAULT 0, level INTEGER DEFAULT 1, points INTEGER DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS players(id INTEGER PRIMARY KEY, name TEXT, position TEXT, rating INTEGER, market_value INTEGER, team_code TEXT)",
  "CREATE TABLE IF NOT EXISTS transfers(id INTEGER PRIMARY KEY, player_id INTEGER, from_team TEXT, to_team TEXT, price INTEGER, date TEXT DEFAULT CURRENT_TIMESTAMP)",
  "CREATE TABLE IF NOT EXISTS reservations(user_id TEXT, team_code TEXT, status TEXT, date TEXT DEFAULT CURRENT_TIMESTAMP)",
];

let ready = false;
async function init(env) {
  if (ready) return;
  await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  const has = await env.DB.prepare("SELECT 1 AS x FROM teams LIMIT 1").first();
  if (!has) {
    const st = [];
    for (const [league, pre, teams] of SEED) {
      st.push(env.DB.prepare("INSERT OR IGNORE INTO leagues(name) VALUES(?)").bind(league));
      teams.forEach(([n, r], i) => {
        const v = VIP.has(n) ? 1 : 0;
        st.push(env.DB.prepare("INSERT INTO teams(code,name,league,reserved,budget,is_vip) VALUES(?,?,?,?,?,?)")
          .bind(`${pre}-${String(i + 1).padStart(2, "0")}`, n, league, r, v ? 3000000 : 1000000, v));
      });
    }
    // بازیکنان نمونه — دیتای واقعی ۲۰۲۶ را جایگزین کنید
    [["بازیکن نمونه ۱", "FW", 80, 200000], ["بازیکن نمونه ۲", "MF", 78, 150000],
     ["بازیکن نمونه ۳", "DF", 76, 120000], ["بازیکن نمونه ۴", "GK", 75, 100000]]
      .forEach((p) => st.push(env.DB.prepare("INSERT INTO players(name,position,rating,market_value) VALUES(?,?,?,?)").bind(...p)));
    await env.DB.batch(st);
  }
  ready = true;
}
const q = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);

// ---------------- Rubika API
async function call(env, method, payload) {
  try {
    const r = await fetch(`https://botapi.rubika.ir/v3/${env.BOT_TOKEN}/${method}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
    });
    return await r.json();
  } catch (e) { console.log("api error", method, String(e)); }
}
const keypad = (rows) => ({
  rows: rows.map((r) => ({ buttons: r.map(([id, t]) => ({ id, type: "Simple", button_text: t })) })),
});
const send = (env, chat, text, rows) =>
  call(env, "sendMessage", { chat_id: chat, text, ...(rows ? { inline_keypad: keypad(rows) } : {}) });
const showMenu = (env, chat, t = "🏠 منوی اصلی") => send(env, chat, t, MENU);
const back = [["menu", "🏠 منو"]];

// ---------------- Logic
async function myTeam(env, uid) {
  const u = await q(env, "SELECT team_code FROM users WHERE user_id=?", uid).first();
  return u?.team_code ? await q(env, "SELECT * FROM teams WHERE code=?", u.team_code).first() : null;
}

async function showTeams(env, chat) {
  const lgs = (await q(env, "SELECT name FROM leagues").all()).results;
  const lines = [], rows = [];
  for (const l of lgs) {
    lines.push(`\n🏆 ${l.name}`);
    const ts = (await q(env, "SELECT * FROM teams WHERE league=?", l.name).all()).results;
    for (const t of ts) {
      lines.push(`${t.reserved ? "✅" : "❌"} ${t.name} (${t.code})`);
      if (!t.reserved) rows.push([[`pick:${t.code}`, `❌ ${t.name} · ${t.code}`]]);
    }
  }
  await send(env, chat, "⚽ انتخاب تیم\n✅ رزرو شده | ❌ آزاد\nکد تیم را بفرستید یا دکمه بزنید:\n" + lines.join("\n"), rows.length ? rows : null);
}

async function pickTeam(env, chat, uid, code) {
  if (await myTeam(env, uid)) return send(env, chat, "⛔ شما تیم دارید. اول از باشگاه خارج شوید.");
  const t = await q(env, "SELECT * FROM teams WHERE code=?", code.toUpperCase()).first();
  if (!t) return send(env, chat, "❓ کد تیم نامعتبر است.");
  const r = await q(env, "UPDATE teams SET reserved=1 WHERE code=? AND reserved=0", t.code).run();
  if (!r.meta.changes) return send(env, chat, "✅ این تیم قبلاً رزرو شده است.");
  await env.DB.batch([
    q(env, "UPDATE users SET team_code=? WHERE user_id=?", t.code, uid),
    q(env, "INSERT INTO reservations(user_id,team_code,status) VALUES(?,?,'active')", uid, t.code),
  ]);
  await showMenu(env, chat, `🎉 تیم ${t.name} به نام شما ثبت شد!\n(ثبت نهایی با مدیر ${ADMIN} هماهنگ می‌شود)`);
}

async function buyPlayer(env, chat, uid, pid) {
  const t = await myTeam(env, uid);
  const p = await q(env, "SELECT * FROM players WHERE id=? AND team_code IS NULL", pid).first();
  if (!t || !p) return send(env, chat, "❌ بازیکن در دسترس نیست.");
  if (t.budget < p.market_value) return send(env, chat, "💸 بودجه کافی نیست.");
  await env.DB.batch([
    q(env, "UPDATE teams SET budget=budget-? WHERE code=?", p.market_value, t.code),
    q(env, "UPDATE players SET team_code=? WHERE id=?", t.code, pid),
    q(env, "INSERT INTO transfers(player_id,from_team,to_team,price) VALUES(?,?,?,?)", pid, null, t.code, p.market_value),
  ]);
  await send(env, chat, `✅ ${p.name} خریداری شد!`, [[["transfers", "🔄 ادامه"], ["menu", "🏠 منو"]]]);
}

async function action(env, chat, uid, a) {
  const t = await myTeam(env, uid);
  if (!t) return showTeams(env, chat);
  const squad = async () => (await q(env, "SELECT * FROM players WHERE team_code=? ORDER BY rating DESC", t.code).all()).results;
  switch (a) {
    case "menu": return showMenu(env, chat);
    case "squad": {
      const s = await squad();
      const txt = s.map((p) => `${p.position} | ${p.name} | ⭐${p.rating}`).join("\n") || "بازیکنی ندارید.";
      return send(env, chat, `⚽ ترکیب ${t.name} (${s.length}/${MIN_SQUAD} حداقل)\n${txt}`, [back]);
    }
    case "transfers": {
      const fa = (await q(env, "SELECT * FROM players WHERE team_code IS NULL ORDER BY rating DESC LIMIT 10").all()).results;
      const rows = fa.map((p) => [[`buy:${p.id}`, `${p.name} ${p.position} ⭐${p.rating} · ${p.market_value.toLocaleString()}$`]]);
      return send(env, chat, fa.length ? `🔄 بازیکنان آزاد\n💰 بودجه: ${t.budget.toLocaleString()}$` : "بازیکن آزادی نیست.", [...rows, back]);
    }
    case "upgrade":
      return send(env, chat, `⬆️ سطح ${t.level} | هزینه ارتقا: ${(t.level * 500000).toLocaleString()}$`, [[["do_upgrade", "ارتقا"]], back]);
    case "do_upgrade": {
      const cost = t.level * 500000;
      if (t.budget < cost) return send(env, chat, "💸 بودجه کافی نیست.");
      await q(env, "UPDATE teams SET budget=budget-?, level=level+1 WHERE code=?", cost, t.code).run();
      return send(env, chat, `✅ ارتقا به سطح ${t.level + 1}`, [back]);
    }
    case "info": {
      const n = (await squad()).length;
      return send(env, chat, `📋 ${t.name} (${t.code})\nلیگ: ${t.league}\n💰 ${t.budget.toLocaleString()}$\nسطح: ${t.level} | امتیاز: ${t.points}\nبازیکنان: ${n} | شرط لیگ (${MIN_LEAGUE}+): ${n >= MIN_LEAGUE ? "✅" : "❌"}`, [back]);
    }
    case "vip": return send(env, chat, `⭐ VIP Market\nبرای خرید VIP با مدیر ${ADMIN} هماهنگ کنید.`, [back]);
    case "table": case "league": {
      const rows = (await q(env, "SELECT name,points FROM teams WHERE league=? AND reserved=1 ORDER BY points DESC", t.league).all()).results;
      return send(env, chat, `📊 جدول ${t.league}\n` + rows.map((r, i) => `${i + 1}. ${r.name} — ${r.points}`).join("\n"), [back]);
    }
    case "builder": return send(env, chat, `🛠 سازنده: ${ADMIN}`, [back]);
    case "leave":
      await env.DB.batch([
        q(env, "UPDATE teams SET reserved=0 WHERE code=?", t.code),
        q(env, "UPDATE players SET team_code=NULL WHERE team_code=?", t.code),
        q(env, "UPDATE users SET team_code=NULL WHERE user_id=?", uid),
        q(env, "UPDATE reservations SET status='left' WHERE user_id=? AND status='active'", uid),
      ]);
      await send(env, chat, "🔙 از باشگاه خارج شدید.");
      return showTeams(env, chat);
  }
}

async function handle(env, d) {
  if (d.inline_message) {
    const m = d.inline_message;
    const chat = m.chat_id, uid = m.sender_id, a = m.aux_data?.button_id || "";
    if (a.startsWith("pick:")) return pickTeam(env, chat, uid, a.slice(5));
    if (a.startsWith("buy:")) return buyPlayer(env, chat, uid, Number(a.slice(4)));
    return action(env, chat, uid, a);
  }
  const u = d.update;
  if (u?.type === "NewMessage") {
    const chat = u.chat_id, uid = u.new_message.sender_id, text = (u.new_message.text || "").trim();
    if (text === "/start") {
      await q(env, "INSERT OR IGNORE INTO users(user_id,name,username) VALUES(?,?,?)", uid, "", "").run();
      const info = await call(env, "getChat", { chat_id: chat });
      const ch = info?.data?.chat || {};
      await q(env, "UPDATE users SET name=?, username=? WHERE user_id=?",
        `${ch.first_name || ""} ${ch.last_name || ""}`.trim(), ch.username || "", uid).run();
      return (await myTeam(env, uid)) ? showMenu(env, chat, "👋 خوش برگشتی!") : showTeams(env, chat);
    }
    if (text.includes("-") && text.length <= 7) return pickTeam(env, chat, uid, text);
    return showMenu(env, chat);
  }
}

// ---------------- Entry
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const secret = (env.BOT_TOKEN || "").slice(-12);

    // یک بار در مرورگر باز کنید: https://<worker>.workers.dev/setup
    if (url.pathname === "/setup") {
      if (!env.BOT_TOKEN) return new Response("BOT_TOKEN تنظیم نشده", { status: 500 });
      const hook = `${url.origin}/webhook/${secret}`;
      const out = [];
      for (const type of ["ReceiveUpdate", "ReceiveInlineMessage"])
        out.push(await call(env, "updateBotEndpoints", { url: hook, type }));
      return new Response(JSON.stringify(out, null, 2));
    }

    if (url.pathname === `/webhook/${secret}` && req.method === "POST") {
      try {
        await init(env);
        await handle(env, await req.json());
      } catch (e) { console.log("handler error", String(e)); }
      return new Response("ok");
    }
    return new Response("Foot Life bot is running ⚽");
  },
};
