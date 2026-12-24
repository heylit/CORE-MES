import { useState } from 'react';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { sayi } from '../cekirdek/bicim.ts';
import { kabulAdediOku } from './kurallar.ts';

// 4718: kalite istasyonunda sayaç ve sayım tuşları çizilmez (600 a); adıma yazılan sağlam buradan ve lotun Kabul'ünden girer. Yazma yolu
// terminalin toplu sağlam girişidir: ilk parça kapısı, SmartES kilidi, geri al ve kuyruk onun kurallarıdır, burada ikinci kural yoktur.
export interface KaliteSayimi {
  iyi: number; kalan: number;
  // TMI işinde hatalı (null: bilinmiyor), öteki işte hurda adedi; `ayrilan` ikisinin toplamıdır.
  hatali: number | null; hataliAdi: 'Hatalı' | 'Hurda'; ayrilan: number;
  // Hatalı ayrılan parça sunucuda, ama paket (kalan adet) daha yenilenmedi.
  ayrilanYolda?: boolean;
  // Sayım şu an kapalıysa nedeni (iş başlamadı, duruşta, sayı SmartES'ten).
  kapali: string | null;
  // Rolün izni yoksa null. `kimlik` verilirse aynı kimlikli ikinci yazım sunucuda elenir.
  yaz: ((adet: number, kimlik?: string) => boolean) | null;
  hataliAyir: (() => void) | null;
  duzelt: (() => void) | null;
}

// Kararın yanındaki ve Sayım bölümündeki adet alanı: boşken öneri geçerlidir (yer tutucuda yazar).
export function AdetAlani({ etiket, metin, oneri, degis }: { etiket: string; metin: string; oneri: number; degis: (m: string) => void }) {
  return (
    <label className="tc-ay1-toplu-alan">
      <span className="tc-ay1-ust-yazi">{etiket}</span>
      <input className="tc-ay1-mono" inputMode="numeric" pattern="[0-9]*" value={metin} placeholder={sayi(oneri)} aria-label={etiket} onChange={(e) => degis(e.target.value)} />
    </label>
  );
}

// `bekler`: lot kararının adedi yazılmak üzere; bu arada elle yazılırsa aynı parça iki kez sayılırdı. `reddedildi`: lotun parçası stokta
// redde ayrıldı, sağlam yazılmaz. `kararOnce`: bu kişi lot kararını henüz vermedi; adet kararın yanında, bulunan kusurlu düşülerek sorulur,
// burada ikinci bir adet alanı farklı öneriyle dururdu.
export function SayimBolumu({ s, bekler, reddedildi, kararOnce }: { s: KaliteSayimi; bekler: boolean; reddedildi: boolean; kararOnce: boolean }) {
  const [metin, metinYaz] = useState('');
  const adet = kabulAdediOku(metin, s.kalan, s.kalan);
  const yazilir = s.yaz !== null && s.kalan > 0 && !reddedildi && !kararOnce;
  const hataliAyir = kararOnce || s.kalan === 0 ? null : s.hataliAyir;
  const yaz = () => { if (adet !== 'hata' && adet > 0 && s.yaz?.(adet)) metinYaz(''); };
  return (
    <section className="tc-ay1-toplu" aria-label="Sayım">
      <div className="tc-ay1-toplu-ust">
        <Simge ad="cube" boyut="k" /><span className="tc-ay1-ust-yazi">Sayım</span>
        <small className="tc-ay1-soluk">{s.kalan > 0 ? `${sayi(s.kalan)} parça yazılmadı` : 'Bütün parçalar yazıldı'}</small>
      </div>
      <dl className="tc-ay1-bitir-ozet">
        <div><dt>Sağlam</dt><dd className="tc-ay1-mono">{sayi(s.iyi)}</dd></div>
        <div data-tur="hurda"><dt>{s.hataliAdi}</dt><dd className="tc-ay1-mono">{s.hatali === null ? '—' : sayi(s.hatali)}</dd></div>
        <div data-tur={s.kalan > 0 ? 'eksik' : undefined}><dt>Kalan</dt><dd className="tc-ay1-mono">{sayi(s.kalan)}</dd></div>
      </dl>
      {yazilir && s.kapali === null ? (
        <div className="tc-ay1-toplu-satir">
          <AdetAlani etiket="Sağlam adet" metin={metin} oneri={s.kalan} degis={metinYaz} />
          <Dugme simge="plus" disabled={bekler || adet === 'hata' || adet === 0} onClick={yaz} tur="birincil">Sağlam yaz</Dugme>
        </div>
      ) : null}
      {yazilir && adet === 'hata' ? <small className="tc-ay1-hata">En çok {sayi(s.kalan)} parça yazılır.</small> : null}
      {s.kapali !== null && s.kalan > 0 ? <small className="tc-ay1-soluk">{s.kapali}</small> : null}
      {kararOnce && s.kapali === null && s.yaz !== null && s.kalan > 0 ? <small className="tc-ay1-soluk">Önce lot kararı; kabul edilen adet buraya yazılır.</small> : null}
      {bekler && yazilir ? <small className="tc-ay1-soluk" role="status">Karar kaydı bekleniyor; kabul edilen adet kayıt gelince yazılır.</small> : null}
      {reddedildi && s.kalan > 0 ? <small className="tc-ay1-soluk">Lot reddedildi; kalan parça sağlam yazılmaz.</small> : null}
      {hataliAyir !== null || s.duzelt !== null ? (
        <div className="tc-ay1-kalite-dugmeler">
          {hataliAyir !== null ? <Dugme tur="tehlike" simge="trash" disabled={bekler} onClick={hataliAyir}>{s.hataliAdi} ayır</Dugme> : null}
          {s.duzelt !== null ? <Dugme tur="ikincil" simge="edit" onClick={s.duzelt}>Sağlamı düzelt</Dugme> : null}
        </div>
      ) : null}
    </section>
  );
}
