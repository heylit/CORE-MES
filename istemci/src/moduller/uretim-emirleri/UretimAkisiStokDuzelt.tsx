import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { HareketCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { AkisDuzeltGovdesi, AkisDuzeltYerleriCevabi } from '#paylasilan/sozlesme/stok-akis-duzelt.ts';
import type { UretimAkisiSatiri, UretimAkisiStokDuzeltmesi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import type { UretimAkisiStokEylemi } from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import { Bant, Dugme, Girdi, Menu, Pencere, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';
import { yerMetni } from './uretim-akisi-yer.ts';

// 4500 (karar a, A pencere): Malzeme ve Stok satırında Nereye'nin yanında "Düzelt" menüsü; seçilen düzeltme pencerede açılır.
// Konum (Nereye, Nereden), miktar, geri alma ve yoldaki teslimi geri çekme; sunucu eski hareketi ters çevirir ve doğrusunu aynı
// işlemde yazar, kayıt silinmez. Düzeltilemeyen satırda Düzelt pasif, nedeni satırda yazılı.

// Stok kaydının uyarısı kapanınca başka yerde okunmaz: olağan bildirimden uzun durur.
// kalan: başka yerde okunmayan işi söyler, kişi kapatana kadar (bir gün) durur.
const STOK_UYARISI_MS = { olagan: 15_000, kalan: 86_400_000 } as const;
export const STOK_EYLEM_ADI: Readonly<Record<UretimAkisiStokEylemi, string>> = {
  nereye: 'Nereye\'yi düzelt', nereden: 'Nereden\'i düzelt', miktar: 'Miktarı düzelt', geri_al: 'Geri al', geri_cek: 'Geri çek (yoldaki teslim)',
};
const ONAY_ADI: Readonly<Record<UretimAkisiStokEylemi, string>> = {
  nereye: 'Taşı', nereden: 'Doğru yerden düş', miktar: 'Miktarı düzelt', geri_al: 'Geri al', geri_cek: 'Geri çek',
};
const ACIKLAMA: Readonly<Record<UretimAkisiStokEylemi, string>> = {
  nereye: 'Eski taşıma geri alınır, aynı malzeme ve miktar seçilen yere taşınır. İkisi tek işlemdir.',
  nereden: 'Yanlış yerden düşülen miktar eski yerine döner, seçilen yerden düşülür. Adımın sayacı değişmez.',
  miktar: 'Eski hareket geri alınır, aynı yerler arasında doğru miktar yazılır.',
  geri_al: 'Hareket ters çevrilir; satır "Geri alındı" olarak kalır.',
  geri_cek: 'Yoldaki teslim iptal edilir; malzeme gönderildiği yerde kalır.',
};

// Yoldaki teslimde Nereye düzeltmesi teslimin hedefini değiştirir (iptal + yeni gönderim).
export const eylemAdi = (d: UretimAkisiStokDuzeltmesi, e: UretimAkisiStokEylemi): string =>
  (e === 'nereye' && d.tur === 'teslim' && d.eylemler.includes('geri_cek') ? 'Hedefi düzelt' : STOK_EYLEM_ADI[e]);

// Düzeltilemeyen satır (mal kabul, geri alma, kalite kararı, faturalı sevk, sayım düzeltmesi, kapanış onaylı, yetkisiz): pasif Düzelt
// ve nedeni satırda yazılı. Kapanış onaylı emirde "Kapanışı geri aç" bağlantısı (4401 madde 5 ile aynı).
export const YETKI_YOK = 'Bu düzeltme için yetkiniz yok.';
export function PasifDuzelt({ satir, engel, kapanis }: { satir: UretimAkisiSatiri; engel: string; kapanis: boolean }) {
  return (
    <span className="tc-ua-stok-pasif">
      <Dugme simge="edit" disabled aria-label={`Düzelt: ${kimlikMetni(satir)} (düzeltilemez)`}>Düzelt</Dugme>
      <small>{engel}</small>
      {kapanis && satir.emir !== null && (
        <Link className="tc-ua-baglanti" to={`/uretim-emirleri/kapanis?emir=${String(satir.emir.id)}`}>Kapanışı geri aç</Link>
      )}
    </span>
  );
}

const ozetMetni = (s: UretimAkisiSatiri): string => {
  const malzeme = s.giren === null ? '' : `${s.giren.ad}${s.giren.miktar === null ? '' : ` ${s.giren.miktar}${s.giren.birim === null ? '' : ` ${s.giren.birim}`}`}`;
  const yol = `${s.nereden === null ? '—' : yerMetni(s.nereden)} → ${s.nereye === null ? '—' : yerMetni(s.nereye)}`;
  return `${malzeme} · ${yol}`;
};
const kimlikMetni = (s: UretimAkisiSatiri): string => `${zamanMetni(s.zaman) ?? ''} ${s.islem}${s.emir === null ? ' · emirsiz' : ` · ${s.emir.no}`}`.trim();

const yolu = (d: UretimAkisiStokDuzeltmesi): string => `/stok/${d.tur === 'hareket' ? 'hareketler' : 'teslimler'}/${String(d.id)}/akis-duzelt`;

function StokDuzeltFormu({ satir, d, eylem, kapat }: { satir: UretimAkisiSatiri; d: UretimAkisiStokDuzeltmesi; eylem: UretimAkisiStokEylemi; kapat: () => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const yerli = eylem === 'nereye' || eylem === 'nereden';
  const yerler = useQuery({
    queryKey: [...anahtarlar.hepsi, 'uretim-akisi', 'stok-yerleri', d.tur, d.id, eylem] as const,
    queryFn: () => api.get<AkisDuzeltYerleriCevabi>(`/stok/akis-duzelt/yerler?tur=${d.tur}&id=${String(d.id)}&eylem=${eylem}`),
    enabled: yerli,
  });
  const [konum, setKonum] = useState('');
  const [miktar, setMiktar] = useState(satir.giren?.miktar ?? '');
  const [neden, setNeden] = useState('');
  const [hata, setHata] = useState<{ konum?: string; miktar?: string; neden?: string; genel?: string }>({});
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [kimlik] = useState(yeniIstekKimligi);
  // 409 ONAY_GEREKLI: bakiye eksiye düşecek; yalnız eksi onayı yetkisi olan aynı düzeltmeyi onayla yeniden gönderir (yeni istek kimliği).
  const [onay, setOnay] = useState<string | null>(null);
  const eksiOnaylar = useYetki().var('stok.eksi-onayla');
  const kilit = useRef(false);
  const mevcut = eylem === 'nereden' ? satir.nereden?.konumId ?? null : satir.nereye?.konumId ?? null;
  const onayla = async (eksiOnay = false) => {
    const h: typeof hata = {};
    if (yerli && konum === '') h.konum = 'Doğru yeri seçin';
    if (eylem === 'miktar' && !/^\s*\d+([.,]\d+)?\s*$/.test(miktar)) h.miktar = 'Miktarı sayı olarak yazın';
    else if (eylem === 'miktar' && miktar.trim() === (satir.giren?.miktar ?? '')) h.miktar = 'Miktar aynı; doğru miktarı yazın';
    if (neden.trim() === '') h.neden = 'Düzeltme nedenini yazın';
    setHata(h);
    if (Object.keys(h).length > 0 || kilit.current) return;
    kilit.current = true;
    setGonderiliyor(true);
    const govde: AkisDuzeltGovdesi = {
      eylem, neden: neden.trim(), ...(yerli ? { konumId: Number(konum) } : {}), ...(eylem === 'miktar' ? { miktar: miktar.trim().replace(',', '.') } : {}),
      ...(eksiOnay ? { eksiOnay: true } : {}),
    };
    try {
      const c = await tekrarKorumaliGonder((b) => api.post<Partial<HareketCevabi>>(yolu(d), govde, b), { istekKimligi: eksiOnay ? yeniIstekKimligi() : kimlik });
      bildirim.bildir('tamam', `${eylemAdi(d, eylem)}: yazıldı; eski satır "Geri alındı" olarak kaldı.`);
      if (c.uyari !== undefined) bildirim.bildir('uyari', c.uyari, { sure: STOK_UYARISI_MS[c.uyariKalir === true ? 'kalan' : 'olagan'] });
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      kapat();
    } catch (x) {
      if (x instanceof ApiHatasi && x.govde.kod === 'ONAY_GEREKLI' && !eksiOnay) setOnay(hataIletisi(x, 'Yetersiz stok.'));
      else setHata({ genel: hataIletisi(x, 'Düzeltme yazılamadı.') });
    } finally {
      kilit.current = false;
      setGonderiliyor(false);
    }
  };
  const secenekler = (yerler.data?.yerler ?? []).filter((y) => y.konumId !== mevcut && y.pasif === null).map((y) => ({
    deger: String(y.konumId), baslik: `${y.ad}${y.serbest === null ? '' : ` · ${y.serbest} serbest`}`,
  }));
  return (
    <div className="tc-ua-stok-form">
      <p className="tc-ua-stok-ozet"><strong>{kimlikMetni(satir)}</strong><span>{ozetMetni(satir)}</span></p>
      <p className="tc-ua-stok-aciklama">{ACIKLAMA[eylem]}</p>
      {yerli && (
        <Secim etiket={eylem === 'nereye' ? 'Doğru Nereye' : 'Doğru Nereden'} required value={konum} hata={hata.konum} disabled={gonderiliyor}
          bosSecenek={yerler.isPending ? 'Yerler yükleniyor…' : 'Yer seçin'} secenekler={secenekler}
          onChange={(o) => { setKonum(o.target.value); setHata((x) => ({ ...x, konum: undefined })); }} />
      )}
      {eylem === 'miktar' && (
        <Girdi etiket={`Doğru miktar${satir.giren?.birim == null ? '' : ` (${satir.giren.birim})`}`} inputMode="decimal" required value={miktar} hata={hata.miktar}
          disabled={gonderiliyor} onChange={(o) => { setMiktar(o.target.value); setHata((x) => ({ ...x, miktar: undefined })); }} />
      )}
      <Girdi etiket="Düzeltme nedeni" required value={neden} maxLength={200} hata={hata.neden} disabled={gonderiliyor}
        onChange={(o) => { setNeden(o.target.value); setHata((x) => ({ ...x, neden: undefined })); }} />
      {hata.genel !== undefined && <Bant ton="hata" rol="alert">{hata.genel}</Bant>}
      {onay !== null && (eksiOnaylar
        ? <Bant ton="uyari" rol="alert" eylem={<Dugme tur="tehlike" yukleniyor={gonderiliyor} onClick={() => { void onayla(true); }}>Eksiye düşerek yaz</Dugme>}>{onay}</Bant>
        : <Bant ton="uyari" rol="alert">{`${onay} Eksi onayı yetkiniz yok; stok sorumlusuna bildirin.`}</Bant>)}
      <span className="tc-ua-stok-dugmeler">
        <Dugme onClick={kapat} disabled={gonderiliyor}>Vazgeç</Dugme>
        <Dugme tur={eylem === 'geri_al' || eylem === 'geri_cek' ? 'tehlike' : 'birincil'} simge={eylem === 'geri_al' || eylem === 'geri_cek' ? 'rotate' : 'check'}
          yukleniyor={gonderiliyor} disabled={neden.trim() === '' || onay !== null} onClick={() => { void onayla(); }}>{ONAY_ADI[eylem]}</Dugme>
      </span>
    </div>
  );
}

const menuOgeleri = (d: UretimAkisiStokDuzeltmesi, sec: (e: UretimAkisiStokEylemi) => void) =>
  d.eylemler.map((e) => ({
    anahtar: e, baslik: eylemAdi(d, e), simge: (e === 'geri_al' || e === 'geri_cek' ? 'rotate' : e === 'miktar' ? 'edit' : 'route') as 'rotate' | 'edit' | 'route',
    ...(e === 'geri_al' || e === 'geri_cek' ? { ton: 'tehlike' as const } : {}),
    sec: () => { sec(e); },
  }));

// Uç yetkisi: hareket stok.geri-al ve taşıma, gönderim ya da çıkış işlemi; yoldaki teslim stok.istek. Ayrıntılı denetim sunucuda.
function yetkiliMi(y: ReturnType<typeof useYetki>, d: UretimAkisiStokDuzeltmesi): boolean {
  if (d.tur === 'teslim') return y.var('stok.istek');
  return y.var('stok.geri-al') && y.herhangi('stok.transfer', 'stok.istek', 'stok.cikis');
}

export function StokDuzeltMenusu({ satir, d }: { satir: UretimAkisiSatiri; d: UretimAkisiStokDuzeltmesi }) {
  const [eylem, setEylem] = useState<UretimAkisiStokEylemi | null>(null);
  const yetki = useYetki();
  if (d.engel !== null) return <PasifDuzelt satir={satir} engel={d.engel} kapanis={d.kapanisKilitli} />;
  if (!yetki.hazir) return null;
  if (!yetkiliMi(yetki, d)) return <PasifDuzelt satir={satir} engel={YETKI_YOK} kapanis={false} />;
  return (
    <span className="tc-ua-stok-eylem" onClick={(o) => { o.stopPropagation(); }} onKeyDown={(o) => { o.stopPropagation(); }}>
      <Menu etiket={`Düzelt: ${kimlikMetni(satir)}`} simge="edit" metin="Düzelt" ipucu={d.engel ?? 'Düzelt'} ogeler={menuOgeleri(d, setEylem)} />
      {eylem !== null && (
        <Pencere acik kapat={() => { setEylem(null); }} baslik={`${eylemAdi(d, eylem)}: ${satir.emir?.no ?? 'emirsiz'}`}>
          <StokDuzeltFormu satir={satir} d={d} eylem={eylem} kapat={() => { setEylem(null); }} />
        </Pencere>
      )}
    </span>
  );
}
