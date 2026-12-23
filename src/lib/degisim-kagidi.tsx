import { Fragment } from 'react';
import { type DegisimDTO, degisimNo } from '@shared/degisim';
import { cevir } from '@shared/dil';
import { iadeNo } from '@shared/iade';
import { tlFis, tlPlain } from '@shared/money';
import { fisDili } from '@shared/profil';
import type { BootstrapDTO } from '@shared/types';
import { EgitimDamgasi, egitimGunu, fisTarihi, Header, Hr, IadeKodu, KdvRows, kdvliFis, KodSatiri, Row } from './print';

/**
 * Değişim fişi (mağaza; docs/kenya/iade-tasarim.md §9): iadenin ve yeni satışın tek kâğıdı, şubenin dilinde. Getirilen ürünler
 * eksiyle ve asıl fişin numarasıyla, yeni ürünler, fark, farkın nasıl ödendiği ya da geri verildiği, vergi dökümü yeni satış ve
 * iade için ayrı, altta yeni satışın iade kodu. Tutarlar sunucunun değişim anında dondurduğu içerikten; yeniden basım aynı kâğıt.
 * Yeni satış sonradan iptal edildiyse (`iptal`) başında ve sonunda iptal yazar, iade kodu yoktur
 */
export function DegisimKagidi({ boot, belge: b }: { boot: BootstrapDTO; belge: DegisimDTO }) {
  const dil = fisDili(boot.profil);
  const egitim = egitimGunu(boot, { kapali: true, trainingDay: b.training });
  const kisi = (etiket: string, ad: string) => (dil === 'tr' ? <Row l={etiket} r={ad} /> : <Row l={`${etiket}: ${ad}`} />);
  const iptal = b.iptal && <div className="rc-stamp">{cevir(dil, 'degisim.fis.iptal')}</div>;
  return (
    <div className="rc">
      <Header boot={boot} title={cevir(dil, 'degisim.fis.baslik')} />
      {egitim && <EgitimDamgasi dil={dil} />}
      {iptal}
      <div className="rc-block">
        <Row l={cevir(dil, 'degisim.fis.no')} r={degisimNo(b.no)} />
        <Row l={cevir(dil, 'fis.fisNo')} r={`#${b.saleNo}`} />
        <Row l={cevir(dil, 'fis.tarih')} r={fisTarihi(boot, b.at)} />
        <Row l={cevir(dil, 'iade.fis.asil')} r={`#${b.orderNo}`} />
        <Row small l={[b.originalDate, b.returnNo != null && iadeNo(b.returnNo)].filter(Boolean).join(' · ')} />
        <Row l={cevir(dil, 'iade.fis.neden')} r={cevir(dil, `iade.neden.${b.reason as 'kusurlu'}`)} />
        {b.note && <Row small l={b.note} />}
        {b.training && <Row strong l={cevir(dil, 'degisim.fis.egitim')} />}
      </div>
      <Hr />
      <div className="rc-caption">{cevir(dil, 'degisim.fis.iadeEdilen')}</div>
      {b.returned.map((l, i) => (
        <Fragment key={i}>
          <Row l={`${l.qty} x ${l.name}`} r={`-${tlPlain(l.amount)}`} />
          {!l.restock && <Row small l={`  ${cevir(dil, 'iade.fis.hasarli')}`} />}
        </Fragment>
      ))}
      <Row strong l={cevir(dil, 'degisim.fis.iadeToplam')} r={`-${tlPlain(b.returnTotal)}`} />
      <Hr />
      <div className="rc-caption">{cevir(dil, 'degisim.fis.yeni')}</div>
      {b.sold.map((l, i) => (
        <Row key={i} l={`${l.qty} x ${l.name}`} r={tlPlain(l.amount)} />
      ))}
      <Row strong l={cevir(dil, 'degisim.fis.yeniToplam')} r={tlPlain(b.newTotal)} />
      {b.discount > 0 && <Row small l={cevir(dil, 'degisim.fis.indirimDahil', { tutar: tlPlain(b.discount) })} />}
      <div className="rc-total">
        <span>{cevir(dil, b.difference > 0 ? 'degisim.fis.odenen' : b.difference < 0 ? 'degisim.fis.geriVerilen' : 'degisim.fis.fark')}</span>
        <span className="rc-r">{tlFis(Math.abs(b.difference))}</span>
      </div>
      <div className="rc-block">
        {b.payments.map((p, i) => (
          <Fragment key={i}>
            <Row l={p.name} r={tlPlain(p.amount)} />
            <KodSatiri p={{ methodName: p.name, reference: p.reference ?? undefined }} dil={dil} />
            {p.given != null && p.change > 0 && (
              <>
                <Row l={cevir(dil, 'fis.verilen')} r={tlPlain(p.given)} />
                <Row l={cevir(dil, 'fis.paraUstu')} r={tlPlain(p.change)} />
              </>
            )}
          </Fragment>
        ))}
        {b.refunds.map((p, i) => (
          <Fragment key={i}>
            <Row l={p.name} r={`-${tlPlain(p.amount)}`} />
            <KodSatiri p={{ methodName: p.name, reference: p.reference ?? undefined }} dil={dil} />
          </Fragment>
        ))}
      </div>
      <Hr />
      {kdvliFis(boot) && (
        <>
          <div className="rc-caption">{cevir(dil, 'degisim.fis.kdvYeni')}</div>
          <KdvRows rows={b.soldKdv} dil={dil} />
          <div className="rc-caption">{cevir(dil, 'degisim.fis.kdvIade')}</div>
          <KdvRows rows={b.returnedKdv} dil={dil} />
          <Hr />
        </>
      )}
      <div className="rc-block">
        {b.userName && kisi(cevir(dil, 'degisim.fis.yapan'), b.userName)}
        {b.approverName && kisi(cevir(dil, 'iade.fis.yetkili'), b.approverName)}
        <Row l={cevir(dil, 'iade.fis.imza')} />
        <div className="rc-sign" aria-hidden="true" />
      </div>
      {iptal || (b.fisKodu && <IadeKodu kod={b.fisKodu} dil={dil} />)}
      {egitim && <EgitimDamgasi dil={dil} />}
      <div className="rc-foot">
        <div className="rc-strong">{cevir(dil, 'fis.alt')}</div>
        {boot.settings.receiptFooter && <div className="rc-pre rc-foot-note">{boot.settings.receiptFooter}</div>}
      </div>
    </div>
  );
}
