import { useState } from 'react';
import { EN_COK_MADDE, MADDE_UZUNLUGU } from '#paylasilan/sevk-duragi.ts';
import type { KontrolMaddesi } from '#paylasilan/sozlesme/sevkiyat-kontrol.ts';
import { Dugme, DurumKutusu, Girdi, Kart, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, hataIletisi } from '../../ortak/veri/api.ts';
import { DigerSayfalar } from './DigerSayfalar.tsx';
import { useKontrolMaddeleri, useKontrolMaddeleriKomutu } from './kontrol-listesi.ts';
import { useYetki } from './veri.ts';
import './sevkiyat.css';

// 4935 (SVK-6 a): kontrol listesinin maddeleri. Program boş listeyle gelir; şirket kendi formunun maddelerini buraya yazar.
export function KontrolMaddeleri() {
  const sorgu = useKontrolMaddeleri();
  const yazar = useYetki().tanimYaz;
  if (sorgu.isPending) return <div className="tc-sevkiyat"><DurumKutusu durum="yukleniyor" /></div>;
  if (sorgu.isError) return <div className="tc-sevkiyat"><DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Kontrol listesi alınamadı')} yenile={() => void sorgu.refetch()} /></div>;
  const { maddeler } = sorgu.data;
  return (
    <div className="tc-sevkiyat">
      <Kart baslik="Kontrol listesi" simge="clipboard-check" sag={<DigerSayfalar />}>
        <p className="tc-sevkiyat-ince">Araca yüklenen ya da firmanın kapıdan aldığı her giden malda bu maddeler sorulur. Listesi eksik kalan mal yine teslim edilir; eksik görünür. Kaliteye haber, Bildirim yönetimi’nde “Sevkiyat kontrol listesi eksik” açıldıysa gider. Yeni madde, kaydedildiği andan sonraki yüklemelerde ve yoldaki işlerde sorulur.</p>
        {/* Kaydedilen liste değişince form baştan kurulur. */}
        {yazar ? <MaddeFormu key={maddeler.map((m) => m.id).join(',')} maddeler={maddeler} />
          : maddeler.length === 0 ? <p className="tc-sevkiyat-bos">Madde yok; kontrol listesi sorulmaz.</p>
            : <ol className="tc-sevkiyat-kl-maddeler">{maddeler.map((m) => <li key={m.id}>{m.metin}</li>)}</ol>}
      </Kart>
    </div>
  );
}

interface Satir { anahtar: number; metin: string }
function MaddeFormu({ maddeler }: { maddeler: readonly KontrolMaddesi[] }) {
  const komut = useKontrolMaddeleriKomutu();
  const { bildir } = useBildirim();
  const [satirlar, satirlarYaz] = useState<Satir[]>(() => maddeler.map((m, i) => ({ anahtar: i, metin: m.metin })));
  const [sonraki, sonrakiYaz] = useState(maddeler.length);
  const degisti = satirlar.length !== maddeler.length || satirlar.some((s, i) => s.metin.trim() !== maddeler[i]!.metin);
  const ekle = () => { satirlarYaz((l) => [...l, { anahtar: sonraki, metin: '' }]); sonrakiYaz((n) => n + 1); };
  const tasi = (i: number, yon: -1 | 1) => satirlarYaz((l) => { const y = [...l]; [y[i], y[i + yon]] = [y[i + yon]!, y[i]!]; return y; });
  const hata = komut.error instanceof ApiHatasi ? komut.error : null;
  const hataliSatir = hata?.govde.alan?.startsWith('maddeler.') ? Number(hata.govde.alan.split('.')[1]) : null;
  const kaydet = () => komut.mutate({ onceki: maddeler.map((m) => m.id), maddeler: satirlar.map((s) => s.metin) }, {
    onSuccess: (c) => bildir('tamam', c.maddeler.length === 0 ? 'Liste boşaltıldı; kontrol listesi artık sorulmaz.' : 'Kontrol listesi kaydedildi.'),
    onError: (h) => bildir('hata', hataIletisi(h, 'Kontrol listesi kaydedilemedi')),
  });
  return (
    <form className="tc-sevkiyat-kl-form" aria-label="Kontrol listesi maddeleri" onSubmit={(e) => { e.preventDefault(); if (degisti) kaydet(); }}>
      {satirlar.length === 0 && <p className="tc-sevkiyat-bos">Madde yok; kontrol listesi sorulmaz.</p>}
      <ol>
        {satirlar.map((s, i) => (
          <li key={s.anahtar}>
            <Girdi etiket={`Madde ${String(i + 1)}`} value={s.metin} maxLength={MADDE_UZUNLUGU} required autoFocus={s.anahtar >= maddeler.length} hata={hataliSatir === i ? hata!.govde.mesaj : undefined}
              onChange={(e) => { komut.reset(); satirlarYaz((l) => l.map((x) => (x === s ? { ...x, metin: e.target.value } : x))); }} />
            <span className="tc-sevkiyat-kl-eylem">
              <Dugme simge="up" aria-label={`Madde ${String(i + 1)} yukarı`} title="Yukarı" disabled={i === 0} onClick={() => tasi(i, -1)} />
              <Dugme simge="down" aria-label={`Madde ${String(i + 1)} aşağı`} title="Aşağı" disabled={i === satirlar.length - 1} onClick={() => tasi(i, 1)} />
              <Dugme simge="trash" aria-label={`Madde ${String(i + 1)} kaldır`} title="Kaldır" onClick={() => satirlarYaz((l) => l.filter((x) => x !== s))} />
            </span>
          </li>
        ))}
      </ol>
      <div className="tc-sevkiyat-ty-alt">
        <Dugme simge="plus" disabled={satirlar.length >= EN_COK_MADDE} title={satirlar.length >= EN_COK_MADDE ? `En çok ${String(EN_COK_MADDE)} madde` : undefined} onClick={ekle}>Madde ekle</Dugme>
        <Dugme type="submit" tur="birincil" yukleniyor={komut.isPending} disabled={!degisti || satirlar.some((s) => s.metin.trim() === '')}>Kaydet</Dugme>
      </div>
    </form>
  );
}
