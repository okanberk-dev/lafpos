import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { REDIS_ONEKI, VERCEL_ALANI } from "@shared/eski-adlar";
import {
  KOMUT_SINYALI_YOLU,
  SINYAL_BOSTA_MS,
  SINYAL_ESKI_BULUT_MS,
  SINYAL_HATA_EN_COK_MS,
  SINYAL_HATA_ILK_MS,
  SINYAL_IZLENIYOR_MS,
} from "@shared/kontrol";
import { internetState, resetInternet } from "../server/lib/internet";
import { signedHeaders } from "../server/lib/signature";
import { type UpstashCall, upstashCommand } from "./fake-upstash";

/**
 * Hızlı komut sorusu (K1; docs/UZAKTAN-YONETIM.md "Hızlı komut sorusu"): kasa Uzaktan'a "bana bekleyen komut var mı"
 * diye sorar (api/_merkez.ts `merkez/komut-var`), "var" derse hemen nabız atar (server/sync/komut-sinyali.ts). Bulut
 * gerçek işleyiciyle (api/uzaktan.ts), Redis bellekte; kasa tarafında Merkez'in kimliği ve nabzı taklit (nabız gerçek
 * bulut ucuna gider), imza gerçek. Eski bulut (404) ve hata beklemesi, hız sınırı, sızıntı ve eski kasa uyumu burada
 */
const ORIGIN = `https://${VERCEL_ALANI}`;
const SECRET = "c".repeat(40);
const KASA_KEY = "kasa-anahtari-sinyal-testi-".padEnd(48, "x");
const BASKA_KEY = "baska-kasa-anahtari-sinyal-".padEnd(48, "y");
const store = new Map<string, string>();
const log: UpstashCall[] = [];
const ENV = [
  "ASILPOS_CLOUD_SECRET",
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "ASILPOS_UZAKTAN_DEMO",
  "ASILPOS_UYE_EPOSTA",
];
const saved: Record<string, string | undefined> = {};

/** Kasa tarafının Merkez'i: kimlik, açık mı, hemen nabız (gerçek bulut ucuna imzalı nabız) */
const merkezTaklidi = vi.hoisted(() => ({
  kayitli: true,
  acik: true,
  hemen: 0,
  /** merkezHemen'in dönüşü: null "nabız atılmadı" (biri sürüyordu ya da az önce atıldı) */
  hemenSonuc: true as boolean | null,
  id: "",
  key: "",
  /** Kasanın "Uzaktan yönetim" ayarı (`remoteControl`) */
  uzaktan: true,
  /** identity() atsın (SQLite meşgul ya da kapanırken): tik süreci düşürmemeli */
  kimlikAtar: false,
}));
vi.mock("../server/sync/merkez", () => ({
  merkezEnabled: () => merkezTaklidi.acik,
  identity: () => {
    if (merkezTaklidi.kimlikAtar) throw new Error("database is locked");
    return {
      id: merkezTaklidi.id,
      key: merkezTaklidi.key,
      registered: merkezTaklidi.kayitli,
    };
  },
  merkezHemen: async () => {
    if (merkezTaklidi.hemenSonuc === null) return null;
    merkezTaklidi.hemen++;
    return merkezTaklidi.hemenSonuc;
  },
}));
vi.mock("../server/env", () => ({ env: { merkezUrl: "" } }));
vi.mock("../server/lib/settings", () => ({
  getSettings: () => ({ remoteControl: merkezTaklidi.uzaktan }),
}));

/** Bulut kipleri: gerçek işleyici, eski bulut (soruyu bilmez: 404), ağ hatası ya da zaman aşımı */
let bulut: "yeni" | "eski" | "yok" | "zaman" = "yeni";
const sorular: string[] = [];

beforeAll(async () => {
  for (const k of ENV) saved[k] = process.env[k];
  for (const k of ENV) delete process.env[k];
  Object.assign(process.env, {
    ASILPOS_CLOUD_SECRET: SECRET,
    KV_REST_API_URL: "https://redis.test",
    KV_REST_API_TOKEN: "t",
    ASILPOS_UZAKTAN_DEMO: "0",
  });
  const { env } = await import("../server/env");
  env.merkezUrl = ORIGIN;
  vi.stubGlobal(
    "fetch",
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === "https://redis.test")
        return new Response(
          JSON.stringify({
            result: upstashCommand(
              store,
              JSON.parse(String(init!.body)) as string[],
              log,
            ),
          }),
        );
      if (url.startsWith(`${ORIGIN}/api/`)) {
        const path = new URL(url).pathname.replace(/^\/api\//, "");
        sorular.push(path);
        if (bulut === "yok") throw new TypeError("fetch failed");
        if (bulut === "zaman")
          throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
        if (bulut === "eski" && path === "merkez/komut-var")
          return new Response(
            JSON.stringify({
              error: "Merkez’de böyle bir uç yok",
              code: "not_found",
            }),
            { status: 404 },
          );
        const { POST } = await import("../api/uzaktan");
        return POST(
          new Request(`${ORIGIN}/api/uzaktan?yol=${path}`, {
            method: "POST",
            headers: init?.headers,
            body: init?.body as string | undefined,
          }),
        );
      }
      return new Response("yok", { status: 404 });
    },
  );
  merkezTaklidi.key = KASA_KEY;
  merkezTaklidi.id = await kayit(KASA_KEY);
  await kayit(BASKA_KEY);
});
afterAll(() => {
  vi.unstubAllGlobals();
  for (const k of ENV)
    saved[k] === undefined
      ? delete process.env[k]
      : (process.env[k] = saved[k]);
});
beforeEach(async () => {
  bulut = "yeni";
  sorular.length = 0;
  merkezTaklidi.hemen = 0;
  merkezTaklidi.hemenSonuc = true;
  merkezTaklidi.kayitli = true;
  merkezTaklidi.acik = true;
  merkezTaklidi.uzaktan = true;
  merkezTaklidi.kimlikAtar = false;
  resetInternet();
  for (const k of [...store.keys()])
    if (k.startsWith(`${REDIS_ONEKI}kontrol:`)) store.delete(k);
  (await import("../api/_merkez")).sinyalSayaclariniSifirla();
  (await import("../server/sync/komut-sinyali")).komutSinyaliniSifirla(0);
});

async function kayit(key: string): Promise<string> {
  const { installIdFor } = await import("../api/_merkez");
  const id = installIdFor(key);
  const body = JSON.stringify({
    id,
    anahtar: key,
    surum: "0.34.0",
    build: 1000,
  });
  const { POST } = await import("../api/uzaktan");
  const res = await POST(
    new Request(`${ORIGIN}/api/uzaktan?yol=merkez/kayit`, {
      method: "POST",
      body,
      headers: {
        "x-forwarded-for": "10.9.9.9",
        ...signedHeaders(
          SECRET,
          "POST",
          new URL(`${ORIGIN}/api/merkez/kayit`),
          body,
        ),
      },
    }),
  );
  expect(res.status).toBe(200);
  return id;
}

/** Doğrudan soru (kasanın göndereceği biçim); imza anahtarı, kimlik ve IP değiştirilebilir */
async function sor(
  o: {
    key?: string;
    id?: string;
    ip?: string;
    body?: string;
    imzasiz?: boolean;
  } = {},
) {
  const { installIdFor } = await import("../api/_merkez");
  const key = o.key ?? KASA_KEY;
  const body = o.body ?? JSON.stringify({ v: 1 });
  const url = new URL(KOMUT_SINYALI_YOLU, ORIGIN);
  const headers: Record<string, string> = {
    "x-forwarded-for": o.ip ?? "10.1.1.1",
    "x-laf-kurulum": o.id ?? installIdFor(key),
    ...(o.imzasiz ? {} : signedHeaders(key, "POST", url, body)),
  };
  const { POST } = await import("../api/uzaktan");
  const res = await POST(
    new Request(`${ORIGIN}/api/uzaktan?yol=merkez/komut-var`, {
      method: "POST",
      headers,
      body,
    }),
  );
  const text = await res.text();
  return {
    status: res.status,
    text,
    body: JSON.parse(text) as Record<string, unknown>,
  };
}

const varKey = (id = merkezTaklidi.id) => `${REDIS_ONEKI}kontrol:var:${id}`;
const teslimKey = (id = merkezTaklidi.id) =>
  `${REDIS_ONEKI}kontrol:teslim:${id}`;
const izleniyorKey = (id = merkezTaklidi.id) =>
  `${REDIS_ONEKI}kontrol:izleniyor:${id}`;

describe("bulut: merkez/komut-var", () => {
  it("imzasız, başka anahtarla imzalı ve bilinmeyen kurulum aynı 401 (hangi kurulumun var olduğu sızmaz); kimliksiz 400", async () => {
    const { installIdFor } = await import("../api/_merkez");
    const imzasiz = await sor({ imzasiz: true });
    const baskasi = await sor({ key: BASKA_KEY, id: merkezTaklidi.id });
    const bilinmeyen = await sor({
      key: "hic-kaydolmamis-anahtar-".padEnd(48, "z"),
      id: installIdFor("hic-kaydolmamis-anahtar-".padEnd(48, "z")),
    });
    for (const r of [imzasiz, baskasi, bilinmeyen])
      expect([r.status, r.body.code]).toEqual([401, "bad_signature"]);
    expect(baskasi.text).toBe(bilinmeyen.text);
    expect((await sor({ id: "kotu" })).status).toBe(400);
    expect((await sor({ body: "x".repeat(300) })).status).toBe(413);
    // Yanıt gövdesi yalnız üç alan: başka kurulumun ya da komutun ayrıntısı yok
    const ok = await sor();
    expect(Object.keys(ok.body).sort()).toEqual(["komut", "ok", "sonra"]);
  });

  it("tek Redis okuması; komut yokken boşta 60 sn, Uzaktan yönetim açıksa ya da komut bekliyorsa 20 sn", async () => {
    log.length = 0;
    expect((await sor()).body).toEqual({
      ok: true,
      komut: false,
      sonra: SINYAL_BOSTA_MS,
    });
    expect(log.map((c) => c.cmd)).toEqual(["MGET"]);
    (await import("../api/_merkez")).sinyalSayaclariniSifirla();
    store.set(izleniyorKey(), "1");
    expect((await sor()).body).toEqual({
      ok: true,
      komut: false,
      sonra: SINYAL_IZLENIYOR_MS,
    });
    (await import("../api/_merkez")).sinyalSayaclariniSifirla();
    store.delete(izleniyorKey());
    store.set(varKey(), String(Date.now()));
    expect((await sor()).body).toEqual({
      ok: true,
      komut: true,
      sonra: SINYAL_IZLENIYOR_MS,
    });
  });

  it('kasaya gitmiş komut "var" sayılmaz (teslim işaretten yeni); eski bulutun "1" işareti teslim yoksa "var"', async () => {
    const { sinyalSayaclariniSifirla } = await import("../api/_merkez");
    const now = Date.now();
    store.set(varKey(), String(now - 5_000));
    store.set(teslimKey(), String(now - 1_000));
    expect((await sor()).body.komut).toBe(false);
    sinyalSayaclariniSifirla();
    store.set(varKey(), String(now));
    expect((await sor()).body.komut).toBe(true);
    sinyalSayaclariniSifirla();
    store.delete(teslimKey());
    store.set(varKey(), "1");
    expect((await sor()).body.komut).toBe(true);
  });

  it("kurulum başına en çok 10 sn’de bir (429, `sonra`); IP başına dakikada 30, Redis’e gitmeden", async () => {
    expect((await sor()).status).toBe(200);
    const sik = await sor();
    expect([sik.status, sik.body.code]).toEqual([429, "rate_limited"]);
    expect(sik.body.sonra).toBe(SINYAL_IZLENIYOR_MS);
    // Başka kurulum kendi sayacında
    expect((await sor({ key: BASKA_KEY })).status).toBe(200);
    const { sinyalSayaclariniSifirla } = await import("../api/_merkez");
    sinyalSayaclariniSifirla();
    // Dakika sınırı testin ortasına düşmesin
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T10:00:05Z"));
    try {
      for (let i = 0; i < 30; i++) await sor({ ip: "10.7.7.7", imzasiz: true });
      log.length = 0;
      const ip = await sor({ ip: "10.7.7.7" });
      expect([ip.status, ip.body.code, ip.body.sonra]).toEqual([
        429,
        "rate_limited",
        60_000,
      ]);
      expect(log).toHaveLength(0);
      // Başka IP etkilenmez
      expect((await sor({ ip: "10.8.8.8" })).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("kasa: hızlı soru (server/sync/komut-sinyali.ts)", () => {
  it('"var" yanıtında hemen nabız; yokken nabız yok; aralık bulutun `sonra`sı: boşta 60 sn (gün açık da olsa), Uzaktan açıkken 20 sn', async () => {
    const { komutSinyaliTick, komutSinyaliDurumu } =
      await import("../server/sync/komut-sinyali");
    const { sinyalSayaclariniSifirla } = await import("../api/_merkez");
    const t0 = Date.now();
    expect(await komutSinyaliTick(t0)).toBe("yok");
    expect(merkezTaklidi.hemen).toBe(0);
    // Bulut boşta 60 sn der; kasa gün açıkken de kısaltmaz (eski 30 sn sınırı yok)
    expect(komutSinyaliDurumu().sonraki).toBe(t0 + SINYAL_BOSTA_MS);
    // Sırası gelmeden sorulmaz
    expect(await komutSinyaliTick(t0 + 30_000)).toBe("sorulmadi");
    // Sahip Uzaktan'ı açtı (bulutun izleniyor işareti): 20 sn
    store.set(izleniyorKey(), "1");
    sinyalSayaclariniSifirla();
    const t1 = t0 + SINYAL_BOSTA_MS;
    expect(await komutSinyaliTick(t1)).toBe("yok");
    expect(komutSinyaliDurumu().sonraki).toBe(t1 + SINYAL_IZLENIYOR_MS);
    store.delete(izleniyorKey());
    store.set(varKey(), String(Date.now()));
    sinyalSayaclariniSifirla();
    const t2 = t1 + SINYAL_IZLENIYOR_MS;
    expect(await komutSinyaliTick(t2)).toBe("var");
    expect(merkezTaklidi.hemen).toBe(1);
    expect(komutSinyaliDurumu().sonraki).toBe(t2 + SINYAL_IZLENIYOR_MS);
    expect(sorular.filter((p) => p === "merkez/komut-var")).toHaveLength(3);
  });

  it("en kötü süre: boştayken sorulan sorudan hemen sonra gelen komut bir dakika içinde nabızla kasaya gider", async () => {
    const { komutSinyaliTick } = await import("../server/sync/komut-sinyali");
    const { sinyalSayaclariniSifirla } = await import("../api/_merkez");
    const t0 = Date.now();
    expect(await komutSinyaliTick(t0)).toBe("yok");
    // Komut sorudan hemen sonra kuyruğa girer
    store.set(varKey(), String(Date.now() + 1));
    sinyalSayaclariniSifirla();
    for (let t = t0 + 5_000; t < t0 + SINYAL_BOSTA_MS; t += 5_000)
      expect(await komutSinyaliTick(t)).toBe("sorulmadi");
    expect(await komutSinyaliTick(t0 + SINYAL_BOSTA_MS)).toBe("var");
    expect(merkezTaklidi.hemen).toBe(1);
  });

  it("kasada uzaktan yönetim kapalıysa soru hiç gitmez; açılınca en geç bir dakikada sorulur", async () => {
    const { komutSinyaliTick, komutSinyaliDurumu } =
      await import("../server/sync/komut-sinyali");
    merkezTaklidi.uzaktan = false;
    const t0 = Date.now();
    expect(await komutSinyaliTick(t0)).toBe("sorulmadi");
    expect(komutSinyaliDurumu().sonraki).toBe(t0 + SINYAL_BOSTA_MS);
    expect(await komutSinyaliTick(t0 + SINYAL_BOSTA_MS)).toBe("sorulmadi");
    expect(sorular).toEqual([]);
    merkezTaklidi.uzaktan = true;
    expect(await komutSinyaliTick(t0 + 2 * SINYAL_BOSTA_MS)).toBe("yok");
    expect(sorular).toEqual(["merkez/komut-var"]);
  });

  it("zaman aşımı ve ağ hatası kasanın internet durumunu \"yok\"a çevirmez (yanlış \"İnternet yok\" şeridi yok); yanıt \"var\" yazar", async () => {
    const { komutSinyaliTick } = await import("../server/sync/komut-sinyali");
    let t = Date.now();
    for (const kip of ["zaman", "yok"] as const) {
      bulut = kip;
      expect(await komutSinyaliTick(t)).toBe("hata");
      expect(internetState().state).toBe("bilinmiyor");
      t += SINYAL_HATA_EN_COK_MS;
    }
    bulut = "yeni";
    expect(await komutSinyaliTick(t)).toBe("yok");
    expect(internetState().state).toBe("var");
    bulut = "zaman";
    expect(await komutSinyaliTick(t + SINYAL_BOSTA_MS)).toBe("hata");
    expect(internetState().state).toBe("var");
  });

  it("tik hiçbir yolda atmaz: kimlik okunamazsa (veritabanı meşgul) hata beklemesi, sahipsiz ret yok", async () => {
    const { komutSinyaliTick, komutSinyaliDurumu } =
      await import("../server/sync/komut-sinyali");
    merkezTaklidi.kimlikAtar = true;
    const t0 = Date.now();
    await expect(komutSinyaliTick(t0)).resolves.toBe("hata");
    expect(komutSinyaliDurumu()).toMatchObject({
      hatalar: 1,
      sonHata: "database is locked",
      sonraki: t0 + SINYAL_HATA_ILK_MS,
    });
    // Bir sonraki tik kilitte takılı kalmaz
    merkezTaklidi.kimlikAtar = false;
    expect(await komutSinyaliTick(t0 + SINYAL_HATA_ILK_MS)).toBe("yok");
  });

  it('"var"da nabız atılamadıysa (biri sürüyordu ya da az önce atıldı) bir sonraki "var" yeniden dener', async () => {
    const { komutSinyaliTick } = await import("../server/sync/komut-sinyali");
    const { sinyalSayaclariniSifirla } = await import("../api/_merkez");
    store.set(varKey(), String(Date.now()));
    const t0 = Date.now();
    merkezTaklidi.hemenSonuc = null;
    expect(await komutSinyaliTick(t0)).toBe("var");
    expect(merkezTaklidi.hemen).toBe(0);
    merkezTaklidi.hemenSonuc = true;
    sinyalSayaclariniSifirla();
    // Dakika dolmadan: önceki "var" nabız atmadığı için sayılmaz
    expect(await komutSinyaliTick(t0 + SINYAL_IZLENIYOR_MS)).toBe("var");
    expect(merkezTaklidi.hemen).toBe(1);
  });

  it('temizlenmeyen işarette art arda "var" dakikada en çok bir nabız', async () => {
    const { komutSinyaliTick } = await import("../server/sync/komut-sinyali");
    const { sinyalSayaclariniSifirla } = await import("../api/_merkez");
    store.set(varKey(), String(Date.now()));
    const t0 = Date.now();
    expect(await komutSinyaliTick(t0)).toBe("var");
    sinyalSayaclariniSifirla();
    expect(await komutSinyaliTick(t0 + SINYAL_IZLENIYOR_MS)).toBe("var");
    expect(merkezTaklidi.hemen).toBe(1);
    sinyalSayaclariniSifirla();
    expect(await komutSinyaliTick(t0 + 3 * SINYAL_IZLENIYOR_MS)).toBe(
      "var",
    );
    expect(merkezTaklidi.hemen).toBe(2);
  });

  it("eski bulut (404): bir saat sorulmaz, nabız eskisi gibi; günlüğe bir kez, anahtarsız", async () => {
    const { komutSinyaliTick, komutSinyaliDurumu } =
      await import("../server/sync/komut-sinyali");
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    bulut = "eski";
    const t0 = Date.now();
    expect(await komutSinyaliTick(t0)).toBe("eski");
    expect(komutSinyaliDurumu()).toMatchObject({
      eskiBulut: true,
      hatalar: 0,
      sonraki: t0 + SINYAL_ESKI_BULUT_MS,
    });
    for (const dk of [1, 10, 59])
      expect(await komutSinyaliTick(t0 + dk * 60_000)).toBe("sorulmadi");
    expect(sorular).toEqual(["merkez/komut-var"]);
    expect(await komutSinyaliTick(t0 + SINYAL_ESKI_BULUT_MS)).toBe(
      "eski",
    );
    expect(info).toHaveBeenCalledTimes(1);
    const yazilan = JSON.stringify(info.mock.calls);
    expect(yazilan).not.toContain(KASA_KEY);
    expect(yazilan).not.toContain("x-laf-signature");
    expect(merkezTaklidi.hemen).toBe(0);
    // Bulut güncellendi: bir saat sonraki soru yanıt alır, kip kalkar
    bulut = "yeni";
    expect(await komutSinyaliTick(t0 + 2 * SINYAL_ESKI_BULUT_MS)).toBe(
      "yok",
    );
    expect(komutSinyaliDurumu().eskiBulut).toBe(false);
    info.mockRestore();
  });

  it("ağ hatası ve 401 üstel bekler (30 sn, 1, 2 dk… en çok 15 dk); başarılı yanıt sayacı sıfırlar", async () => {
    const { komutSinyaliTick, komutSinyaliDurumu, hataBeklemesi } =
      await import("../server/sync/komut-sinyali");
    expect([1, 2, 3, 4, 5, 6, 10].map(hataBeklemesi)).toEqual([
      SINYAL_HATA_ILK_MS,
      60_000,
      120_000,
      240_000,
      480_000,
      SINYAL_HATA_EN_COK_MS,
      SINYAL_HATA_EN_COK_MS,
    ]);
    bulut = "yok";
    let t = Date.now();
    for (const bekleme of [30_000, 60_000, 120_000]) {
      expect(await komutSinyaliTick(t)).toBe("hata");
      expect(komutSinyaliDurumu().sonraki).toBe(t + bekleme);
      t += bekleme;
    }
    expect(komutSinyaliDurumu()).toMatchObject({
      hatalar: 3,
      sonHata: "fetch failed",
    });
    // Kayıtsız anahtarla imza (bulut 401): yine hata beklemesi
    bulut = "yeni";
    merkezTaklidi.key = "kaydolmamis-anahtar-sinyal-".padEnd(48, "q");
    expect(await komutSinyaliTick(t)).toBe("hata");
    expect(komutSinyaliDurumu()).toMatchObject({
      hatalar: 4,
      sonHata: "HTTP 401",
      sonraki: t + 240_000,
    });
    merkezTaklidi.key = KASA_KEY;
    t += 240_000;
    expect(await komutSinyaliTick(t)).toBe("yok");
    expect(komutSinyaliDurumu()).toMatchObject({ hatalar: 0, sonHata: null });
  });

  it("429: bulutun dediği kadar, en az 60 sn; Merkez kapalı ya da kaydolmamış kurulumda soru gitmez", async () => {
    const { komutSinyaliTick, komutSinyaliDurumu } =
      await import("../server/sync/komut-sinyali");
    const t0 = Date.now();
    expect(await sor()).toMatchObject({ status: 200 });
    expect(await komutSinyaliTick(t0)).toBe("hata");
    expect(komutSinyaliDurumu()).toMatchObject({
      sonHata: "HTTP 429",
      sonraki: t0 + SINYAL_BOSTA_MS,
      hatalar: 0,
    });
    sorular.length = 0;
    merkezTaklidi.acik = false;
    expect(await komutSinyaliTick(t0 + SINYAL_BOSTA_MS)).toBe(
      "sorulmadi",
    );
    merkezTaklidi.acik = true;
    merkezTaklidi.kayitli = false;
    expect(await komutSinyaliTick(t0 + SINYAL_BOSTA_MS)).toBe(
      "sorulmadi",
    );
    expect(sorular).toEqual([]);
  });

  it("bulut aralık söylemezse 60 sn; aralık 15 sn ile 5 dk arasına kırpılır", async () => {
    const { komutSinyaliTick, komutSinyaliDurumu } =
      await import("../server/sync/komut-sinyali");
    const asil = globalThis.fetch;
    const yanitlar = [
      { ok: true, komut: false },
      { ok: true, komut: false, sonra: 1 },
      { ok: true, komut: false, sonra: 99 * 60_000 },
    ];
    vi.stubGlobal("fetch", async () => Response.json(yanitlar.shift()));
    try {
      const t0 = Date.now();
      await komutSinyaliTick(t0);
      expect(komutSinyaliDurumu().sonraki).toBe(t0 + SINYAL_BOSTA_MS);
      let t = komutSinyaliDurumu().sonraki;
      await komutSinyaliTick(t);
      expect(komutSinyaliDurumu().sonraki).toBe(t + 15_000);
      t = komutSinyaliDurumu().sonraki;
      await komutSinyaliTick(t);
      expect(komutSinyaliDurumu().sonraki).toBe(t + 5 * 60_000);
    } finally {
      vi.stubGlobal("fetch", asil);
    }
  });
});

describe("eski kasa ve eski bulut uyumu", () => {
  it("eski kasa (yalnız nabız) için bir şey değişmez: nabız işareti temizler, soru hiç gelmese de komut nabızla gider", async () => {
    const { installIdFor } = await import("../api/_merkez");
    store.set(varKey(), String(Date.now() - 1_000));
    const body = JSON.stringify({
      surum: "0.33.3",
      build: 1000,
      gunAcik: true,
      kesinHedef: true,
      kontrol: { ozet: "x" },
    });
    const { POST } = await import("../api/uzaktan");
    const res = await POST(
      new Request(`${ORIGIN}/api/uzaktan?yol=merkez/nabiz`, {
        method: "POST",
        body,
        headers: {
          "x-laf-kurulum": installIdFor(KASA_KEY),
          ...signedHeaders(
            KASA_KEY,
            "POST",
            new URL(`${ORIGIN}/api/merkez/nabiz`),
            body,
          ),
        },
      }),
    );
    expect(res.status).toBe(200);
    // Kuyruk boştu: işaret temizlendi; yeni kasanın sorusu da artık "yok" der
    expect(store.has(varKey())).toBe(false);
    expect((await sor()).body.komut).toBe(false);
  });

  it('okunamayan kuyruk kaydı işareti sonsuza dek tutmaz: nabız işareti siler, soru "yok" der; teslim edilebilir komut varsa işaret kalır', async () => {
    const { installIdFor } = await import("../api/_merkez");
    const { POST } = await import("../api/uzaktan");
    const komutKey = `${REDIS_ONEKI}kontrol:komut:${merkezTaklidi.id}`;
    const nabiz = async () => {
      const body = JSON.stringify({ surum: "0.34.0", build: 1000, gunAcik: true, kesinHedef: true, kontrol: { ozet: "x" } });
      const res = await POST(
        new Request(`${ORIGIN}/api/uzaktan?yol=merkez/nabiz`, {
          method: "POST",
          body,
          headers: {
            "x-laf-kurulum": installIdFor(KASA_KEY),
            ...signedHeaders(KASA_KEY, "POST", new URL(`${ORIGIN}/api/merkez/nabiz`), body),
          },
        }),
      );
      expect(res.status).toBe(200);
      return (await res.json()) as { kontrol?: { komutlar?: unknown[] } };
    };
    // Bozuk ve eski biçim kayıtlar (komut değil): kuyruk boş görünür, eskiden işaret '1' olarak geri konurdu
    store.set(komutKey, JSON.stringify({ k_bozuk: "{bozuk", k_eski: JSON.stringify({ id: "k_eski", tur: "eski.tur", at: 1, ozet: "x" }) }));
    store.set(varKey(), String(Date.now() - 1_000));
    await nabiz();
    expect(store.has(varKey())).toBe(false);
    expect((await sor()).body.komut).toBe(false);
    // İkinci nabız da işareti geri koymaz (her nabızda boşuna kuyruk okunmaz)
    await nabiz();
    expect(store.has(varKey())).toBe(false);
    // Geçerli bir komut varsa (ör. nabız kuyruğu okuduktan sonra girdi) işaret kalır ve komut teslim edilir
    const kayit = { id: "k_".padEnd(20, "a"), tur: "urun.satis", at: Date.now(), ozet: "Tükendi: Latte", kim: "sahip@ornek.test", veri: { id: "u1", satista: false } };
    store.set(komutKey, JSON.stringify({ k_bozuk: "{bozuk", [kayit.id]: JSON.stringify(kayit) }));
    store.set(varKey(), String(Date.now()));
    const j = await nabiz();
    expect(j.kontrol?.komutlar?.length).toBe(1);
    expect(store.has(varKey())).toBe(true);
  });

  it('özetteki `hizliKomut` yalnız `true` ise saklanır (ekran süreyi buna göre yazar); eski kasa göndermez, alan yok', async () => {
    const { installIdFor } = await import('../api/_merkez');
    const { durumParmakIzi, KOMUT_TURLERI } = await import('../shared/kontrol');
    const { POST } = await import('../api/uzaktan');
    const durumKey = `${REDIS_ONEKI}kontrol:durum:${merkezTaklidi.id}`;
    for (const [hizli, beklenen] of [[true, true], ['evet', undefined], [undefined, undefined]] as const) {
      store.delete(durumKey);
      const d = { v: 1, at: Date.now(), acik: true, turler: [...KOMUT_TURLERI], anahtar: '', personel: [], roller: [], servisModu: 'masa', ...(hizli !== undefined ? { hizliKomut: hizli } : {}) };
      const body = JSON.stringify({ surum: '0.34.0', build: 1000, gunAcik: true, kesinHedef: true, kontrol: { ozet: durumParmakIzi(d as never), durum: d } });
      const res = await POST(new Request(`${ORIGIN}/api/uzaktan?yol=merkez/nabiz`, { method: 'POST', body, headers: { 'x-laf-kurulum': installIdFor(KASA_KEY), ...signedHeaders(KASA_KEY, 'POST', new URL(`${ORIGIN}/api/merkez/nabiz`), body) } }));
      expect(res.status).toBe(200);
      store.delete(`${REDIS_ONEKI}kontrol:ozet:${merkezTaklidi.id}`);
      expect((JSON.parse(store.get(durumKey) ?? '{}') as { hizliKomut?: unknown }).hizliKomut).toBe(beklenen);
    }
  });
});
