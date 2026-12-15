import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AkisDuzeltGovdesi, AkisDuzeltYerleriCevabi } from '#paylasilan/sozlesme/stok-akis-duzelt.ts';
import type { UretimAkisiSatiri, UretimAkisiStokDuzeltmesi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import type { UretimAkisiStokEylemi } from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import { Bant, Dugme, Girdi, Menu, Pencere, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';
import { yerMetni } from './uretim-akisi-yer.ts';

// 4500 (karar a, A pencere): Malzeme ve Stok satırında Nereye'nin yanında "Düzelt" menüsü; seçilen düzeltme pencerede açılır.
// Konum (Nereye, Nereden), miktar, geri alma ve yoldaki teslimi geri çekme; sunucu eski hareketi ters çevirir ve doğrusunu aynı
// işlemde yazar, kayıt silinmez. Düzeltilemeyen satırda Düzelt pasif, nedeni satırda yazılı.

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

// Düzeltilemeyen satır (mal kabul, geri alma, kalite kararı, faturalı sevk, sayım düzeltmesi, kapanış onaylı): pasif Düzelt ve nedeni
// satırda yazılı; üç seçenekte aynı.
export function PasifDuzelt({ satir, d }: { satir: UretimAkisiSatiri; d: UretimAkisiStokDuzeltmesi }) {
  return (
    <span className="tc-ua-stok-pasif">
      <Dugme simge="edit" disabled aria-label={`Düzelt: ${kimlikMetni(satir)} (düzeltilemez)`}>Düzelt</Dugme>
      <small>{d.engel}</small>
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
  const kilit = useRef(false);
  const mevcut = eylem === 'nereden' ? satir.nereden?.konumId ?? null : satir.nereye?.konumId ?? null;
  const onayla = async () => {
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
    };
    try {
      await tekrarKorumaliGonder((b) => api.post(yolu(d), govde, b), { istekKimligi: kimlik });
      bildirim.bildir('tamam', `${eylemAdi(d, eylem)}: yazıldı; eski satır "Geri alındı" olarak kaldı.`);
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      kapat();
    } catch (x) {
      setHata({ genel: hataIletisi(x, 'Düzeltme yazılamadı.') });
    } finally {
      kilit.current = false;
      setGonderiliyor(false);
    }
  };
  const secenekler = (yerler.data?.yerler ?? []).filter((y) => y.konumId !== mevcut).map((y) => ({
    deger: String(y.konumId), baslik: `${y.ad}${y.serbest === null ? '' : ` · ${y.serbest} serbest`}${y.pasif === null ? '' : ` · ${y.pasif}`}`,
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
      <span className="tc-ua-stok-dugmeler">
        <Dugme onClick={kapat} disabled={gonderiliyor}>Vazgeç</Dugme>
        <Dugme tur={eylem === 'geri_al' || eylem === 'geri_cek' ? 'tehlike' : 'birincil'} simge={eylem === 'geri_al' || eylem === 'geri_cek' ? 'rotate' : 'check'}
          yukleniyor={gonderiliyor} onClick={() => { void onayla(); }}>{ONAY_ADI[eylem]}</Dugme>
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

export function StokDuzeltMenusu({ satir, d }: { satir: UretimAkisiSatiri; d: UretimAkisiStokDuzeltmesi }) {
  const [eylem, setEylem] = useState<UretimAkisiStokEylemi | null>(null);
  if (d.engel !== null) return <PasifDuzelt satir={satir} d={d} />;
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
