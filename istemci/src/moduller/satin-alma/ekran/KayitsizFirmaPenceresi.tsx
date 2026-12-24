import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AramaliSecim, Dugme, Girdi, Pencere, Rozet, useBenzerFirmaOnayi, useFirmaLogoSecimi } from '../../../ortak/arayuz/index.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import type { KayitsizFirmaAcilisi } from '../merkez/kayitsiz-firma-kopru.ts';
import { backend, S } from '../merkez/store.ts';
import './kayitsiz-firma.css';

// 4661 a: kayıtlı olmayan firmaya sipariş verilmez. Seçili her kayıtsız teklif bir satırdır: kayıtlı firmaya bağlanır (CORE firmaları,
// CORE'da yoksa Logo carileri) ya da adı dolu kısa formla yeni firma açılıp bağlanır. Teklifin fiyatı, vadesi ve eki değişmez.
export const KAYITSIZ_BASLIK = 'Bu firma kayıtlı değil';
export const KAYITSIZ_METIN = 'Sipariş verebilmek için önce kaydedin. Teklifin fiyatı, vadesi ve eki aynı kalır, yalnız firması dolar.';
const YETKISIZ = 'Yeni firmayı Müşteri ve Tedarikçi kaydı açabilen bir yetkili (satın alma ya da finans yöneticisi) açar; ondan isteyin, sonra burada bağlayın.';

export function KayitsizFirmaPenceresi({ acilis, kapat }: { acilis: KayitsizFirmaAcilisi | null; kapat: () => void }) {
  const [bagli, bagliYaz] = useState<Record<string, string>>({});
  const r = acilis ? S.requests[acilis.talepId] : undefined;
  const satirlar = acilis ? acilis.teklifIdler.map((id) => ({ id, q: r?.quotes.find((x) => x.id === id) })) : [];
  const hepsi = satirlar.length > 0 && satirlar.every((x) => bagli[x.id] !== undefined);
  const kapa = () => { bagliYaz({}); kapat(); };
  return (
    <Pencere acik={acilis !== null} kapat={kapa} baslik={satirlar.length > 1 ? 'Bu firmalar kayıtlı değil' : KAYITSIZ_BASLIK}
      alt={(
        <>
          <Dugme onClick={kapa} data-ilk-odak>{hepsi ? 'Kapat' : 'Vazgeç'}</Dugme>
          {acilis?.devam && <Dugme tur="birincil" simge="check" disabled={!hepsi} onClick={() => { const d = acilis.devam!; kapa(); d.yap(); }}>{acilis.devam.etiket}</Dugme>}
        </>
      )}>
      <p className="sa-kf-giris">{KAYITSIZ_METIN}</p>
      <ul className="sa-kf-liste" aria-label="Kayıtlı olmayan tedarikçiler">
        {satirlar.map(({ id, q }) => (
          <KayitsizSatiri key={id} talepId={acilis!.talepId} teklifId={id} ad={q?.supplierName?.trim() || 'Adsız tedarikçi'}
            bagliAd={bagli[id] ?? null} baglandi={(ad) => { bagliYaz((o) => ({ ...o, [id]: ad })); }} />
        ))}
      </ul>
    </Pencere>
  );
}

function KayitsizSatiri({ talepId, teklifId, ad, bagliAd, baglandi }: {
  talepId: string; teklifId: string; ad: string; bagliAd: string | null; baglandi: (ad: string) => void;
}) {
  const yetki = useYetki();
  const acar = yetki.var('musteri-tedarikci.yaz');
  const [ara, araYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const [calisiyor, calisiyorYaz] = useState(false);
  const [yeni, yeniYaz] = useState<{ ad: string; vergiNo: string; il: string; telefon: string; ePosta: string } | null>(null);
  const [kimlik] = useState(() => yeniIstekKimligi());
  const metin = ara.trim();
  const core = useQuery({ queryKey: ['satin-alma', 'kayitsiz-firma-ara', metin], queryFn: () => backend.firmaAra(metin), enabled: metin.length >= 2 && bagliAd === null, staleTime: 30_000 });
  const bagla = async (firmaId: number, firmaAdi: string) => {
    calisiyorYaz(true); hataYaz(null);
    const ileti = await backend.teklifFirmasiBagla(talepId, teklifId, firmaId);
    calisiyorYaz(false);
    if (ileti === null) { yeniYaz(null); baglandi(firmaAdi); } else hataYaz(ileti);
  };
  const benzer = useBenzerFirmaOnayi({ etiket: 'Buna bağla', uygun: (f) => f.aktif });
  const logo = useFirmaLogoSecimi(ara, { tur: 'tedarikci', alindiSonra: (f) => { void bagla(f.id, f.ad); } });
  const secenekler = [
    ...(core.data ?? []).map((f) => ({ deger: `c:${f.id}`, baslik: f.ad, alt: f.tedarikci ? 'Tedarikçi' : 'Firma kartı' })),
    ...logo.secenekler.map((c) => ({ deger: `logo:${String(c.logoKayitNo)}`, baslik: c.ad, alt: `Logo · ${c.kod}` })),
  ];
  const sec = (deger: string) => {
    if (deger.startsWith('logo:')) { const c = logo.secenekler.find((x) => `logo:${String(x.logoKayitNo)}` === deger); if (c) logo.al(c); return; }
    const f = (core.data ?? []).find((x) => `c:${x.id}` === deger);
    if (f) void bagla(Number(f.id), f.ad);
  };
  const ac = async () => {
    if (!yeni || yeni.ad.trim() === '') { hataYaz('Firma adını yazın.'); return; }
    calisiyorYaz(true); hataYaz(null);
    try {
      const s = await benzer.sor((benzerOnayi) => backend.firmaEkle(kimlik, { ...yeni, ad: yeni.ad.trim() }, benzerOnayi));
      const f = 'secilen' in s ? s.secilen : s.yazilan;
      calisiyorYaz(false);
      await bagla(Number(f.id), f.ad);
    } catch (h) {
      calisiyorYaz(false);
      hataYaz(h instanceof Error ? h.message : 'Firma açılamadı.');
    }
  };
  const durum = metin === '' ? null : core.isFetching || logo.araniyor ? 'Aranıyor…' : secenekler.length === 0 ? (logo.ileti ?? 'Eşleşen firma yok.') : null;
  const alan = (k: 'ad' | 'vergiNo' | 'il' | 'telefon' | 'ePosta') => ({
    value: yeni?.[k] ?? '', onChange: (e: { target: { value: string } }) => { yeniYaz((o) => (o ? { ...o, [k]: e.target.value } : o)); },
  });
  return (
    <li className="sa-kf-satir" data-bagli={bagliAd !== null ? '' : undefined}>
      <div className="sa-kf-ad"><b>{ad}</b>{bagliAd !== null ? <Rozet ton="tamam">{`${bagliAd} firmasına bağlandı`}</Rozet> : <Rozet ton="uyari" gorunum="cizgi">Kayıtlı değil</Rozet>}</div>
      {bagliAd === null && yeni === null && (
        <div className="sa-kf-eylem">
          <AramaliSecim etiket={`${ad}: kayıtlı firmaya bağla`} yerTutucu="Firma adı yazın" secenekler={secenekler} deger="" sec={sec} araDegisti={araYaz}
            disabled={calisiyor} ek={durum && <p className="tc-ksecici-ipucu" role="status">{durum}</p>} />
          {acar
            ? <Dugme simge="user-plus" disabled={calisiyor} onClick={() => { yeniYaz({ ad, vergiNo: '', il: '', telefon: '', ePosta: '' }); hataYaz(null); }}>Yeni firma aç</Dugme>
            : <small className="sa-kf-not">{YETKISIZ}</small>}
        </div>
      )}
      {bagliAd === null && yeni !== null && (
        <div className="sa-kf-form" role="group" aria-label={`${ad}: yeni firma`}>
          <Girdi etiket="Firma adı" required maxLength={160} {...alan('ad')} />
          <Girdi etiket="Vergi no" maxLength={30} {...alan('vergiNo')} />
          <Girdi etiket="İl" maxLength={60} {...alan('il')} />
          <Girdi etiket="Telefon" maxLength={40} {...alan('telefon')} />
          <Girdi etiket="E-posta" type="email" maxLength={160} {...alan('ePosta')} />
          <span className="sa-kf-form-eylem">
            <Dugme disabled={calisiyor} onClick={() => { yeniYaz(null); hataYaz(null); }}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="check" yukleniyor={calisiyor} onClick={() => { void ac(); }}>Firmayı aç ve bağla</Dugme>
          </span>
        </div>
      )}
      {hata && <p className="sa-kf-hata" role="alert">{hata}</p>}
      {logo.pencere}
      {benzer.pencere}
    </li>
  );
}
