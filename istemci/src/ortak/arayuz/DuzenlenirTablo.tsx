import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Dugme } from './Dugme.tsx';
import { CokSatir } from './Alan.tsx';
import { Pencere } from './Pencere.tsx';
import { Simge } from './Simge.tsx';
import { Tablo, type Sutun } from './Tablo.tsx';
import { hucreMetni, secenekEsle, sonrakiKonum, yapistirmaEsle, type DuzenSutunu, type GecisYonu } from './duzenlenir-tablo.ts';

// Hücre içinde düzenlenen tablo (4207 dilim 1). `Tablo` aynen kalır; ekran sütunun `hucre`sine `duzen.hucre(...)` verir.
// Hücreye basınca yerinde yazılır: Enter alt satıra, Tab sağdaki düzenlenir hücreye (Shift ile ters), Esc vazgeçer, alandan
// çıkınca yazılır. Girdi kapanınca (Esc, tablonun sonu) odak hücrenin düğmesine döner. Seçimli sütunda yazdıkça liste süzülür; yazılan kod ya da başlıkla seçeneğe eşlenir. Kayıt ekranın işidir:
// hücre yalnız `yaz` ile taslağa yazar (tek taslak, tek Kaydet).

interface Acik { anahtar: string; sutun: string; deger: string }
type Bitis = GecisYonu | 'vazgec' | 'cik';

export interface HucreEki {
  hata?: string | undefined;
  // Kayıtlıdan farklıysa hücrede değişiklik noktası çıkar.
  degisti?: boolean;
}

export interface HucreDuzeni<T> {
  hucre: (t: T, s: DuzenSutunu, ek?: HucreEki) => ReactNode;
  // Yeni satır eklenince ilk hücresini açmak için.
  ac: (anahtar: string, sutun: string) => void;
  kapat: () => void;
  acik: { anahtar: string; sutun: string } | null;
}

export function useHucreDuzeni<T>({ satirlar, sutunlar, satirAnahtari, oku, yaz, yazabilir, etiket, kapali }: {
  // Ekranda görünen sırayla (süzülmüş liste); Enter/Tab bu sırayla gezer.
  satirlar: readonly T[];
  sutunlar: readonly DuzenSutunu[];
  satirAnahtari: (t: T) => string;
  oku: (t: T, sutun: string) => string;
  yaz: (anahtar: string, sutun: string, deger: string) => void;
  yazabilir: boolean;
  // Ekran okuyucu için satırın adı ("Balon 12").
  etiket: (t: T) => string;
  // Bu satırda bu hücre kapalı (ör. talaşlı olmayan operasyonda tezgâh): gri çizilir, açılmaz, klavyeyle gezerken atlanır.
  kapali?: (t: T, sutun: string) => boolean;
}): HucreDuzeni<T> {
  const [acik, acikYaz] = useState<Acik | null>(null);
  const son = useRef<Acik | null>(null);
  son.current = acik;
  // Girdi kapanınca odağın döneceği hücre düğmesi (düğme çizilince odaklanır, sonra boşalır).
  const geriOdak = useRef<{ anahtar: string; sutun: string } | null>(null);
  const acilir = (t: T, s: DuzenSutunu) => yazabilir && !s.kilitli && !(kapali?.(t, s.anahtar) ?? false);

  const ac = (anahtar: string, sutun: string) => {
    const t = satirlar.find((x) => satirAnahtari(x) === anahtar);
    const s = sutunlar.find((x) => x.anahtar === sutun);
    if (t === undefined || s === undefined || !acilir(t, s)) return;
    acikYaz({ anahtar, sutun, deger: hucreMetni(s, oku(t, sutun)) });
  };

  // Aynı yönde sonraki açılabilir hücre (kapalı hücreler atlanır); yoksa null.
  const sonrakiAcik = (satir: number, sutun: number, yon: GecisYonu): { t: T; s: DuzenSutunu } | null => {
    let k = sonrakiKonum({ satir, sutun }, yon, satirlar.length, sutunlar);
    for (let i = 0; k !== null && i <= satirlar.length * sutunlar.length; i++) {
      const t = satirlar[k.satir];
      const s = sutunlar[k.sutun];
      if (t !== undefined && s !== undefined && acilir(t, s)) return { t, s };
      k = sonrakiKonum(k, yon, satirlar.length, sutunlar);
    }
    return null;
  };

  // `kimin` açık hücreyi taşır: Enter ile sonraki hücre açıldıktan sonra eski girdinin geç gelen blur'u yeni hücreyi kapatmasın.
  const bitir = (kimin: { anahtar: string; sutun: string }, yon: Bitis) => {
    const d = son.current;
    if (d === null || d.anahtar !== kimin.anahtar || d.sutun !== kimin.sutun) return;
    const s = sutunlar.find((x) => x.anahtar === d.sutun);
    if (yon !== 'vazgec' && s !== undefined) {
      const deger = s.tur === 'secim' ? (secenekEsle(d.deger, s.secenekler ?? []) ?? d.deger.trim()) : d.deger;
      const t = satirlar.find((x) => satirAnahtari(x) === d.anahtar);
      if (t === undefined || oku(t, d.sutun) !== deger) yaz(d.anahtar, d.sutun, deger);
    }
    son.current = null;
    // Alandan çıkınca odak kullanıcının bastığı yerdedir; geri çekilmez.
    if (yon === 'cik') { acikYaz(null); return; }
    const satir = satirlar.findIndex((x) => satirAnahtari(x) === d.anahtar);
    const sutun = sutunlar.findIndex((x) => x.anahtar === d.sutun);
    const n = yon === 'vazgec' || satir < 0 || sutun < 0 ? null : sonrakiAcik(satir, sutun, yon);
    if (n === null) geriOdak.current = { anahtar: d.anahtar, sutun: d.sutun };
    acikYaz(n === null ? null : { anahtar: satirAnahtari(n.t), sutun: n.s.anahtar, deger: hucreMetni(n.s, oku(n.t, n.s.anahtar)) });
  };

  const hucre = (t: T, s: DuzenSutunu, ek: HucreEki = {}): ReactNode => {
    const anahtar = satirAnahtari(t);
    const deger = oku(t, s.anahtar);
    const ad = `${etiket(t)} ${s.baslik}`;
    if (acik !== null && acik.anahtar === anahtar && acik.sutun === s.anahtar) {
      return (
        <HucreGirdisi s={s} ad={ad} deger={acik.deger} hata={ek.hata}
          yaz={(v) => { acikYaz((d) => (d === null ? d : { ...d, deger: v })); }}
          bitir={(yon) => { bitir({ anahtar, sutun: s.anahtar }, yon); }} />
      );
    }
    const metin = hucreMetni(s, deger);
    // Hata dokunmatikte de görünsün: başlık ipucu yalnız farede çıkar.
    const icerik = <>{metin === '' ? <span className="tc-dt-bos">—</span> : metin}{ek.hata === undefined ? null : <small className="tc-dt-hata">{ek.hata}</small>}</>;
    const ortak = { 'data-hata': ek.hata === undefined ? undefined : '', 'data-degisti': ek.degisti ? '' : undefined, title: ek.hata };
    if (s.kilitli) {
      return <span className="tc-dt-deger" data-kilitli="" {...ortak}><Simge ad="lock" boyut="k" />{icerik}</span>;
    }
    const kapaliMi = kapali?.(t, s.anahtar) ?? false;
    if (!yazabilir || kapaliMi) return <span className="tc-dt-deger" data-kapali={kapaliMi ? '' : undefined} {...ortak}>{icerik}</span>;
    const odakla = (el: HTMLButtonElement | null) => {
      const g = geriOdak.current;
      if (el !== null && g !== null && g.anahtar === anahtar && g.sutun === s.anahtar) { geriOdak.current = null; el.focus(); }
    };
    return (
      <button ref={odakla} type="button" className="tc-dt-deger" {...ortak} onClick={() => { ac(anahtar, s.anahtar); }}
        aria-label={`${ad}: ${metin === '' ? 'boş' : metin}${ek.degisti ? ', değişti' : ''}${ek.hata === undefined ? '' : `. ${ek.hata}`}`}>
        {icerik}
      </button>
    );
  };

  return { hucre, ac, kapat: () => { son.current = null; acikYaz(null); }, acik: acik === null ? null : { anahtar: acik.anahtar, sutun: acik.sutun } };
}

function HucreGirdisi({ s, ad, deger, hata, yaz, bitir }: {
  s: DuzenSutunu; ad: string; deger: string; hata: string | undefined; yaz: (v: string) => void; bitir: (yon: Bitis) => void;
}) {
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const liste = useId();
  // Tab ile geçilen hücre yana kayan tablonun dışında kalabilir; odaklanınca görünür alana gelir. İmleç sona konur (Excel'de F2 gibi):
  // tek dokunuşla bütün değerin üzerine yazılmaz.
  useEffect(() => {
    const g = ref.current;
    if (!g) return;
    g.focus();
    g.setSelectionRange(g.value.length, g.value.length);
    g.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  }, []);
  const tus = (o: KeyboardEvent<HTMLElement>) => {
    if (o.key === 'Escape') { o.preventDefault(); bitir('vazgec'); return; }
    if (o.key === 'Tab') { o.preventDefault(); bitir(o.shiftKey ? 'sol' : 'sag'); return; }
    // Uzun metinde Shift+Enter satır başıdır.
    if (o.key === 'Enter' && !o.altKey && !(o.shiftKey && s.tur === 'uzun')) { o.preventDefault(); bitir(o.shiftKey ? 'ust' : 'alt'); }
  };
  const ortak = {
    className: 'tc-dt-girdi', 'aria-label': ad, value: deger, 'aria-invalid': hata === undefined ? undefined : true,
    onKeyDown: tus, onBlur: () => { bitir('cik'); },
  };
  if (s.tur === 'secim') {
    return (
      <>
        <input ref={ref} {...ortak} list={liste} autoComplete="off" onChange={(o) => { yaz(o.target.value); }} />
        <datalist id={liste}>{(s.secenekler ?? []).map((x) => <option key={x.deger} value={x.baslik}>{x.deger === x.baslik ? undefined : x.deger}</option>)}</datalist>
      </>
    );
  }
  return (
    <textarea ref={ref} {...ortak} rows={s.tur === 'uzun' ? 3 : 1} inputMode={s.tur === 'sayi' ? 'decimal' : undefined}
      onChange={(o) => { yaz(o.target.value); }} />
  );
}

export type SatirHatalari = Map<string, Partial<Record<string, string>>>;

// Excel'den yapıştırma (4187 kalıbı, ortak): yapıştırılan satırlar önce burada eşlenir; hatalı satır işaretlenir ve eklenmez.
// Seçimli sütunda listede olmayan değer hatadır. Eklenenler ekranın taslağına girer, kaydedilene kadar taslaktır.
export function ExcelYapistirPenceresi<T>({ ilk, sutunlar, donustur, hatalar, satirAnahtari, oku, kapat, ekle, ipucu }: {
  ilk: string;
  sutunlar: readonly DuzenSutunu[];
  // Eşlenmiş satır (sütun -> metin; seçimliler seçenek değerine çevrilmiş) -> ekranın taslak satırı.
  donustur: (r: Record<string, string>, sira: number) => T;
  // Yapıştırılan satırların hataları (satır anahtarı -> sütun -> ileti); ekran var olan satırlarla tekrarı da burada denetler.
  hatalar: (yeni: readonly T[]) => SatirHatalari;
  satirAnahtari: (t: T) => string;
  oku: (t: T, sutun: string) => string;
  kapat: () => void;
  ekle: (satirlar: T[]) => void;
  ipucu?: string;
}) {
  const [metin, metinYaz] = useState(ilk);
  const esleme = metin.trim() === '' ? null : yapistirmaEsle(metin, sutunlar);
  const listeDisi = new Map<number, Partial<Record<string, string>>>();
  const satirlar = (esleme?.satirlar ?? []).map((r, i) => {
    const c: Record<string, string> = { ...r };
    for (const s of sutunlar) {
      const v = r[s.anahtar];
      if (s.tur !== 'secim' || v === undefined) continue;
      const e = secenekEsle(v, s.secenekler ?? []);
      if (e === null) listeDisi.set(i, { ...listeDisi.get(i), [s.anahtar]: `${s.baslik} listede yok: ${v}` });
      else c[s.anahtar] = e;
    }
    return donustur(c, i);
  });
  const hata: SatirHatalari = new Map(hatalar(satirlar));
  satirlar.forEach((t, i) => { const l = listeDisi.get(i); if (l) hata.set(satirAnahtari(t), { ...hata.get(satirAnahtari(t)), ...l }); });
  const gecerli = satirlar.filter((t) => !hata.has(satirAnahtari(t)));
  const hataliSayi = satirlar.length - gecerli.length;
  const gorunen: Sutun<T>[] = sutunlar.filter((s) => esleme?.sutunlar.includes(s.anahtar)).map((s) => ({
    anahtar: s.anahtar, baslik: s.baslik, kes: s.tur === 'uzun',
    hucre: (t) => {
      const v = hucreMetni(s, oku(t, s.anahtar)) || '—';
      return hata.get(satirAnahtari(t))?.[s.anahtar] === undefined ? v : <span className="tc-dt-hatali">{v}</span>;
    },
  }));
  // Neden ayrı sütunda ve kırılarak tam görünür: telefonda dar hücrede kesilmez, yapıştırılmayan sütundaki hata da (ör. takım notu) satırda okunur.
  const neden: Sutun<T> = {
    anahtar: 'tc-dt-neden', baslik: 'Neden',
    hucre: (t) => {
      const l = Object.entries(hata.get(satirAnahtari(t)) ?? {}).flatMap(([a, e]) => {
        if (e === undefined) return [];
        const b = sutunlar.find((s) => s.anahtar === a)?.baslik;
        return [b === undefined || e.startsWith(b) ? e : `${b}: ${e}`];
      });
      return l.length === 0 ? '' : <span className="tc-dt-neden">{l.join(' ')}</span>;
    },
  };
  const SUT: Sutun<T>[] = hataliSayi === 0 ? gorunen : [...gorunen.slice(0, 1), neden, ...gorunen.slice(1)];
  return (
    <Pencere acik kapat={kapat} tur="tam" baslik="Excel'den yapıştır"
      alt={(
        <>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={gecerli.length === 0} onClick={() => { ekle(gecerli); }}>{gecerli.length} satırı ekle</Dugme>
        </>
      )}>
      <div className="tc-dt-yapistir">
        <CokSatir etiket="Excel'den kopyaladığınız satırlar" rows={4} value={metin} onChange={(o) => { metinYaz(o.target.value); }}
          ipucu={ipucu ?? `Başlık satırını da kopyalarsanız sütunlar adından eşlenir; yoksa tablonun sırası (${sutunlar.filter((s) => !s.kilitli).slice(0, 3).map((s) => s.baslik).join(', ')}, ...) kullanılır.`} />
        {esleme !== null && (
          <>
            <p className="tc-dt-not" role="status">
              {satirlar.length} satır, {esleme.sutunlar.length} sütun tanındı{esleme.baslikli ? ' (başlıktan)' : ''}{hataliSayi > 0 ? ` · ${String(hataliSayi)} satır hatalı, eklenmez` : ''}
            </p>
            {esleme.tekrarlanan.length > 0 ? (
              <p className="tc-dt-not" data-ton="uyari">
                İlk satırda {esleme.tekrarlanan.join(', ')} iki kez geçiyor; başlık sayılmadı, sütunlar tablonun sırasıyla eşlendi. Başlıklardan birini düzeltip yeniden yapıştırın.
              </p>
            ) : null}
            <Tablo etiket="Yapıştırılan satırlar" kip="kaydir" sutunlar={SUT} satirlar={satirlar} satirAnahtari={satirAnahtari} />
          </>
        )}
      </div>
    </Pencere>
  );
}
