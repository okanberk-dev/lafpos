import { createServer as createHttp, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createHttps } from 'node:https';
import type { AddressInfo } from 'node:net';

/**
 * Testler için sahte Pavo cihazı (yerel ağ REST). Pavo'nun REST sayfasındaki kurallarla: seri no aynı olmalı,
 * parmak izi eşleştirmedekiyle aynı olmalı, sıra no öncekinden kesin büyük olmalı, tarih ±300 sn içinde olmalı;
 * `/Ping` ve `/Pairing` muaf. Aynı anda tek istek: ikinci istek "meşgul" hatası alır. `/CompleteSale` kasiyer
 * cihazda bitirene kadar (testte `pay`, `abandon`, `reject`) açık kalır. Satış kaydı Pavo'nun satış biçiminde
 * (AddedPayments, FinancialDocuments). Banka gün sonu (`/PerformEOD`, `/PrintEODCopy`) Pavo'nun REST paketindeki
 * örnek yanıtların biçiminde: kartla alınan ödemeler açık batch'e girer, gün sonu batch'i kapatıp özeti döner.
 */

export interface FakeSale {
  orderNo: string;
  body: Record<string, unknown>;
  state: 'open' | 'paid' | 'abandoned' | 'failed';
  record?: Record<string, unknown>;
}

export interface FakePavo {
  url: string;
  serial: string;
  sales: Map<string, FakeSale>;
  requests: { path: string; body: Record<string, unknown> }[];
  /** Cihazın ekranındaki satışı ödenmiş bitirir (tutar TL) */
  pay(orderNo: string, payments: { type: number; amount: number; status?: number }[], doc?: { invoiceNo: string; typeName?: string }): void;
  abandon(orderNo: string): void;
  reject(orderNo: string, code: string, message: string): void;
  /** Bundan sonraki `/CompleteSale` hemen bu yanıtla döner */
  nextSaleReply: Record<string, unknown> | null;
  /**
   * `/GetSaleResult` (kaldırılana dek her biri) satış kaydına bakmadan bu yanıtla döner: isteğin reddi (ör. eşleştirmesi
   * bozulmuş cihazın 73'ü), satış hakkında bir şey söylemez
   */
  saleResultReply: Record<string, unknown> | null;
  /** `/GetSaleResult` yanıtsız kalır, öbür uçlar yanıt verir */
  saleResultSilent: boolean;
  /**
   * Bu KDV oranlı kalemi olan her `/CompleteSale`'i kod 224 ile hemen reddeder (Marina, 29 Aralık 2026); null: hepsini alır.
   * Sayı 224'ün `ErrorCode`'da sayı mı metin mi geldiği sahada görülmedi, ikisi de denenir
   */
  kdvRed: { oran: number; kod?: string | number } | null;
  /** `/Ping` seri no'ya bakmaz (Pavo'nun belgesi `/Ping`'i `TransactionHandle` denetiminden muaf tutar) */
  pingSerisiz: boolean;
  /** Bundan sonraki istekler yanıtsız kalır (bağlantı açık, cevap yok) */
  silent: boolean;
  /**
   * `/PerformEOD`: `ok` batch kapanır, özet döner · `fail` 5085 "Günsonu alınamadı" (batch açık kalır) · `silent` batch
   * kapanır ama yanıt gelmez (yanıtı kaybolan gün sonu) · `drop` istek işlenmez, batch açık kalır, yanıt gelmez
   */
  eodMode: 'ok' | 'fail' | 'silent' | 'drop';
  /**
   * `/PrintEODCopy`'nin yanıtı: `null` normal · `http404` gövdesiz HTTP 404 (sahada N86, uç yok) · nesne: bu JSON yanıt
   * (ör. eşleştirmesi bozulmuş cihazın 74'ü)
   */
  /** `httpNNN`: gövdesiz HTTP yanıtı (404 uç yok, 500 cihazın iç hatası...) */
  eodCopyReply: null | `http${number}` | Record<string, unknown>;
  /** `/Ping` JSON yerine bu HTTP koduyla gövdesiz yanıt verir (seri no'suz Ping'i reddeden cihaz) */
  pingHttpStatus: number | null;
  /** Satış ekrandayken de `/Ping`'i yanıtlar (gerçek cihazın ne yaptığı bilinmiyor); öbür uçlar yine "meşgul" */
  pingMesgulken: boolean;
  /** Cihazda onay verilmedi: `/Pairing` hata döner */
  eslesmeRed: boolean;
  /** `/PaymentMediators`'ın `Data`'sı (biçimi belgesiz; farklı biçimler denenir) */
  mediatorsData: unknown;
  /** KDV gruplarını listeleyen uç: yalnız `yol` tanınır, `data` döner; null: N86'nın bilmediği uca verdiği gövdesiz 404 */
  kdvGrubu: { yol: string; data: unknown } | null;
  /** `ok` gün sonunun yanıtı bu kadar gecikir (bankalara bağlanan cihaz) */
  eodDelayMs: number;
  /** Kapanmış batch'ler (son gün sonu en sonda) */
  batches: { batchNo: number; dateTime: string; eodData: Record<string, unknown> }[];
  /** Açık batch'e AsilPOS dışından kart işlemi (TL) */
  addCardTransaction(amount: number): void;
  /** Cihazın kendi menüsünden gün sonu (AsilPOS'a istek gelmez); `agoMs` kadar önce alınmış gibi */
  menuEod(agoMs?: number): void;
  /**
   * Modem cihaza yeni adres verdi: eski adreste kimse kalmaz (açık bağlantılar kopar), aynı cihaz (satışları, eşleştirmesi,
   * sıra no'su, sertifikası) `host`'ta aynı portta dinler. Ekrandaki satış sürer. Yeni adres `url`'de de yazılır
   */
  tasi(host: string): Promise<string>;
  /** Aynı cihaz bir adreste daha dinler (kablo ve Wi-Fi birlikte); `url` değişmez */
  adresEkle(host: string): Promise<string>;
  close(): Promise<void>;
}

const tr = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const trAmount = (kurus: number) => tr.format(kurus / 100);
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** Cihazın saat biçimi: gg.aa.yyyy ss:dd (İstanbul) */
const deviceTime = (ms: number) => {
  const d = new Date(ms + 3 * 3600_000);
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};

const ok = (extra: Record<string, unknown> = {}) => ({ HasError: false, HasAbondon: false, ErrorCode: null, Message: 'İşlem başarılı', ...extra });
const err = (code: string, message: string, extra: Record<string, unknown> = {}) => ({ HasError: true, HasAbondon: false, ErrorCode: code, Message: message, ...extra });

/** Cihazın kod 224 cümlesi (Marina'nın ekranında göründüğü gibi) */
export const naceRet = (oran: number) => `NACE faaliyet kodunuza göre %${oran}.0 KDV ile satış yapamazsınız.`;

export async function startFakePavo(opts: { serial?: string; tls?: { key: string; cert: string }; host?: string; port?: number } = {}): Promise<FakePavo> {
  const serial = opts.serial ?? 'PAV860000001';
  let fingerprint: string | null = null;
  let lastSeq = 0;
  let busy = false;
  const waiting = new Map<string, (reply: Record<string, unknown>) => void>();
  /** Açık batch'in kart işlemleri (kuruş; iptal eksi) */
  let open: { amount: number; at: number }[] = [];

  /** Pavo'nun örnek yanıtındaki biçim (kart no ve işlem dökümü dahil: AsilPOS bunları saklamamalı) */
  const closeBatch = (now = Date.now()) => {
    const batchNo = (device.batches.at(-1)?.batchNo ?? 277) + 1;
    const total = open.reduce((a, t) => a + t.amount, 0);
    const eodData = {
      isyeriSlipIsim: 'PAVO TEST',
      isyeriSlipAdres: 'PAVO TEST',
      tcKimlikNo: '11111111111',
      vergiNo: '1111111111',
      serialNo: serial,
      batchNo: pad(batchNo, 6),
      dateTime: deviceTime(now),
      acquirers: [
        {
          acquirerId: '1',
          acquirerName: 'Test Bankası',
          acquirerMerchantId: '000000000000002',
          acquirerTerminalId: '10002791',
          hasCard: 'true',
          cardTransactions: [
            {
              title: 'Test Bankası - Kart İşlemleri - TL',
              transactions: open.map((t, i) => ({
                operationName: t.amount < 0 ? 'Satış İptal' : 'Satış',
                transactionNo: pad(i + 1, 6),
                dateTime: deviceTime(t.at),
                amount: `${trAmount(Math.abs(t.amount))} TL`,
                cardNo: '4111 **** **** 8707 ',
                authorizationCode: pad(i + 2, 6),
                cardTitle: 'Yurt İçi VISA Kredi',
              })),
              summaries: [{ operationName: 'Satış', transactionCount: String(open.length), totalAmount: trAmount(total) }],
            },
          ],
          cardTotals: [{ currency: 'TL', transactionCount: String(open.length), totalAmount: `${trAmount(total)} TL` }],
          acquirerTotalCount: String(open.length),
          hasFast: 'false',
          fastTransactions: [],
          fastTotals: [],
          acquirerEodMessage: 'TechPOS Günsonu Mesajı',
        },
      ],
      grandTotals: [{ currency: 'TL', transactionCount: String(open.length), totalAmount: `${trAmount(total)} TL` }],
    };
    open = [];
    const batch = { batchNo, dateTime: eodData.dateTime, eodData };
    device.batches.push(batch);
    return batch;
  };

  const device: FakePavo = {
    url: '',
    serial,
    sales: new Map(),
    requests: [],
    nextSaleReply: null,
    saleResultReply: null,
    saleResultSilent: false,
    kdvRed: null,
    pingSerisiz: false,
    silent: false,
    eodMode: 'ok',
    eodDelayMs: 0,
    eodCopyReply: null,
    pingHttpStatus: null,
    pingMesgulken: false,
    eslesmeRed: false,
    kdvGrubu: null,
    mediatorsData: [{ Mediator: 1, Name: 'Nakit' }, { Mediator: 2, Name: 'Kredi Kartı' }],
    batches: [],
    addCardTransaction(amount) {
      open.push({ amount: Math.round(amount * 100), at: Date.now() });
    },
    menuEod(agoMs = 0) {
      closeBatch(Date.now() - agoMs);
    },
    pay(orderNo, payments, doc) {
      const sale = device.sales.get(orderNo)!;
      sale.state = 'paid';
      sale.record = {
        OrderNo: orderNo,
        SaleNumber: 'S-1',
        StatusId: 3,
        TotalPrice: sale.body.TotalPrice,
        AddedPayments: payments.map((p, i) => ({ Id: i + 1, StatusId: p.status ?? 2, PaymentAmount: p.amount, PaymentTypeId: p.type, PaymentMediatorId: p.type })),
        FinancialDocuments: doc ? [{ Id: 1, InvoiceNo: doc.invoiceNo, DocumentNo: 'D1', Type: { Id: 1, Name: doc.typeName ?? 'e-Arşiv Fatura', Cancellable: true } }] : [],
      };
      // Kartla alınan etkin ödemeler bankanın açık batch'ine girer (gün sonunda toplanır)
      for (const p of payments) if (p.type === 2 && (p.status ?? 2) === 2) open.push({ amount: Math.round(p.amount * 100), at: Date.now() });
      waiting.get(orderNo)?.(ok({ Data: sale.record }));
    },
    abandon(orderNo) {
      device.sales.get(orderNo)!.state = 'abandoned';
      waiting.get(orderNo)?.({ HasError: true, HasAbondon: true, ErrorCode: '1001', Message: 'İşlem kullanıcı tarafından iptal edildi' });
    },
    reject(orderNo, code, message) {
      device.sales.get(orderNo)!.state = 'failed';
      waiting.get(orderNo)?.(err(code, message));
    },
    async tasi(host) {
      await sus();
      device.url = await dinle(host);
      return device.url;
    },
    adresEkle: (host) => dinle(host),
    async close() {
      for (const done of waiting.values()) done(err('0', 'kapandı'));
      await sus();
    },
  };

  const read = (req: IncomingMessage) =>
    new Promise<Record<string, unknown>>((resolve) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>));
    });
  const send = (res: ServerResponse, body: Record<string, unknown>) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    const body = await read(req);
    const path = req.url ?? '';
    device.requests.push({ path, body });
    if (device.silent) return; // yanıt yok
    if (req.method !== 'POST') return send(res, err('405', 'Yalnız POST'));
    if (busy && !(device.pingMesgulken && path === '/Ping')) return send(res, err('9001', 'Cihaz meşgul'));
    if (path === '/Ping' && device.pingHttpStatus) {
      res.writeHead(device.pingHttpStatus);
      return res.end();
    }
    if (path === '/Ping' && device.pingSerisiz) return send(res, ok({ Message: 'Pong' }));
    const h = (body.TransactionHandle ?? {}) as { SerialNumber?: string; Fingerprint?: string; TransactionSequence?: number; TransactionDate?: string };
    if (h.SerialNumber !== serial) return send(res, err('2001', 'Seri numarası eşleşmiyor'));
    const at = Date.parse(h.TransactionDate ?? '');
    if (!Number.isFinite(at) || Math.abs(at - Date.now()) > 300_000) return send(res, err('2002', 'İşlem tarihi geçersiz'));
    if (path === '/Ping') return send(res, ok({ Message: 'Pong' }));
    if (path === '/Pairing') {
      if (device.eslesmeRed) return send(res, err('2005', 'Eşleştirme reddedildi'));
      fingerprint = h.Fingerprint ?? null;
      lastSeq = h.TransactionSequence ?? 0;
      return send(res, ok({ Message: 'Eşleştirme başarılı' }));
    }
    if (!fingerprint || h.Fingerprint !== fingerprint) return send(res, err('2003', 'Eşleştirme bulunamadı'));
    if (typeof h.TransactionSequence !== 'number' || h.TransactionSequence <= lastSeq) return send(res, err('2004', 'İşlem sıra numarası geçersiz'));
    lastSeq = h.TransactionSequence;

    if (/TaxGroup/.test(path)) {
      if (device.kdvGrubu?.yol === path) return send(res, ok({ Data: device.kdvGrubu.data }));
      res.writeHead(404);
      return void res.end();
    }
    if (path === '/PaymentMediators') return send(res, ok({ Data: device.mediatorsData }));
    if (path === '/CompleteSale') {
      const sale = body.Sale as Record<string, unknown>;
      const orderNo = String(sale.OrderNo);
      device.sales.set(orderNo, { orderNo, body: sale, state: 'open' });
      if (device.nextSaleReply) {
        const reply = device.nextSaleReply;
        device.nextSaleReply = null;
        if (reply.HasError) device.sales.get(orderNo)!.state = 'failed';
        return send(res, reply);
      }
      const red = device.kdvRed;
      if (red && (sale.AddedSaleItems as { TaxGroupCode: string }[]).some((i) => i.TaxGroupCode === `KDV${red.oran}`)) {
        device.sales.get(orderNo)!.state = 'failed';
        return send(res, { HasError: true, HasAbondon: false, ErrorCode: red.kod ?? 224, Message: naceRet(red.oran), Data: null });
      }
      busy = true;
      waiting.set(orderNo, (reply) => {
        waiting.delete(orderNo);
        busy = false;
        send(res, reply);
      });
      return;
    }
    if (path === '/GetSaleResult') {
      if (device.saleResultSilent) return;
      if (device.saleResultReply) return send(res, device.saleResultReply);
      const orderNo = String((body.Sale as { OrderNo?: string } | undefined)?.OrderNo ?? '');
      const sale = device.sales.get(orderNo);
      if (!sale) return send(res, err('3001', 'Satış bulunamadı'));
      if (sale.state === 'paid') return send(res, ok({ Data: sale.record }));
      if (sale.state === 'abandoned') return send(res, { HasError: true, HasAbondon: true, ErrorCode: '1001', Message: 'İptal edildi' });
      if (sale.state === 'failed') return send(res, err('3002', 'Satış başarısız'));
      return send(res, ok({ Data: { OrderNo: orderNo, StatusId: 1 } }));
    }
    if (path === '/PerformEOD') {
      if (device.eodMode === 'fail') return send(res, { HasAbondon: false, HasError: true, ErrorCode: 5085, Message: 'Günsonu alınamadı', Data: null });
      if (device.eodMode === 'drop') return; // istek işlenmedi: gün sonu yok, yanıt yok
      const batch = closeBatch();
      if (device.eodMode === 'silent') return; // gün sonu alındı ama yanıt gelmiyor
      const reply = ok({ Message: null, Data: { gunSonu: 'Günsonu Tamamlandı', eodData: batch.eodData, eodJson: [], eodText: [], eodImage: '' } });
      if (device.eodDelayMs > 0) return void setTimeout(() => send(res, reply), device.eodDelayMs);
      return send(res, reply);
    }
    const copyReply = device.eodCopyReply;
    if (path === '/PrintEODCopy' && typeof copyReply === 'string') {
      res.writeHead(Number(copyReply.slice(4)));
      return res.end();
    }
    if (path === '/PrintEODCopy' && copyReply && typeof copyReply === 'object') return send(res, copyReply);
    if (path === '/PrintEODCopy') {
      const want = (body.EODCopy as { batchNo?: number } | undefined)?.batchNo;
      const batch = want == null ? device.batches.at(-1) : device.batches.find((b) => b.batchNo === want);
      if (!batch) return send(res, err('5075', 'Batch bulunamadı.'));
      return send(res, ok({ Message: null, Data: { printEODCopyResultMessage: 'Başarılı', eodData: batch.eodData, eodJson: [], eodText: [], eodImage: '' } }));
    }
    return send(res, err('404', 'Bilinmeyen uç'));
  };

  const servers: Server[] = [];
  /** Cihazın REST portu: ilk dinlemede sistem seçer, sonraki adreslerde aynı port */
  let port = opts.port ?? 0;
  const dinle = async (host: string): Promise<string> => {
    const server: Server = opts.tls ? createHttps({ key: opts.tls.key, cert: opts.tls.cert }, (q, r) => void handler(q, r)) : createHttp((q, r) => void handler(q, r));
    await new Promise<void>((r, x) => server.once('error', x).listen(port, host, () => r()));
    servers.push(server);
    port = (server.address() as AddressInfo).port;
    return `${opts.tls ? 'https' : 'http'}://${host}:${port}`;
  };
  const sus = async () => {
    for (const server of servers.splice(0)) {
      await new Promise<void>((r) => {
        server.close(() => r());
        server.closeAllConnections();
      });
    }
  };
  device.url = await dinle(opts.host ?? '127.0.0.1');
  return device;
}
