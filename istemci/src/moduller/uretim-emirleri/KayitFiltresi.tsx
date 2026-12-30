import { SORUNLU_SONUCLAR, URETIM_AKISI_ASAMALARI, URETIM_AKISI_ASAMA_ADLARI, URETIM_AKISI_KAYNAKLARI, URETIM_AKISI_KAYNAK_ADLARI, type UretimAkisiAraligi, type UretimAkisiKaynagi } from '#paylasilan/sozlesme/uretim-akisi-sabitleri.ts';
import type { UretimAkisiCevabi, UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { Dugme, Girdi, IsaretKutusu, Secim } from '../../ortak/arayuz/index.ts';
import { bugun } from './adim-tablosu.ts';
import { ARALIKLAR, KAYIT_FILTRESIZ, gunHatasi, kayitCipleri, type KayitFiltresi } from './kayit-filtresi.ts';
import { SuzgecPaneli } from './SuzgecPaneli.tsx';

export type AsamaSayilari = UretimAkisiCevabi['asamalar'];
export function asamaSayilari(satirlar: readonly UretimAkisiSatiri[]): AsamaSayilari {
  const s = Object.fromEntries(URETIM_AKISI_ASAMALARI.map((a) => [a, { toplam: 0, sorunlu: 0 }])) as AsamaSayilari;
  for (const x of satirlar) { s[x.asama].toplam += 1; if (SORUNLU_SONUCLAR.includes(x.sonuc)) s[x.asama].sorunlu += 1; }
  return s;
}

// Aşama düğmesi satırı olan aşamada ve seçili aşamada çıkar. Sorunlu kayıt varsa sayısı araç satırında kendi düğmesindedir: panel açılmadan görünür.
export function KayitFiltreDugmesi({ filtre, yaz, sayilar }: { filtre: KayitFiltresi; yaz: (f: KayitFiltresi) => void; sayilar: AsamaSayilari | undefined }) {
  const topla = (alan: 'toplam' | 'sorunlu') => (sayilar === undefined ? 0 : URETIM_AKISI_ASAMALARI.reduce((t, a) => t + sayilar[a][alan], 0));
  const sorunlu = topla('sorunlu');
  const hata = gunHatasi(filtre);
  return (
    <>
      <SuzgecPaneli cipler={kayitCipleri(filtre).map((c) => ({ ...c, kaldir: () => { yaz(c.kalan); } }))} temizle={() => { yaz(KAYIT_FILTRESIZ); }}>
        <fieldset className="tc-kf-zaman">
          <legend>Zaman ve kaynak</legend>
          <Secim etiket="Zaman" value={filtre.aralik} secenekler={ARALIKLAR} onChange={(o) => {
            const aralik = o.target.value as UretimAkisiAraligi;
            yaz({ ...filtre, aralik, ...(aralik === 'ozel' ? { bas: bugun(), bit: bugun() } : { bas: '', bit: '' }) });
          }} />
          <Secim etiket="Kaynak" value={filtre.kaynak} bosSecenek="Tümü" secenekler={URETIM_AKISI_KAYNAKLARI.map((k) => ({ deger: k, baslik: URETIM_AKISI_KAYNAK_ADLARI[k] }))}
            onChange={(o) => { yaz({ ...filtre, kaynak: o.target.value as UretimAkisiKaynagi | '' }); }} />
          {filtre.aralik === 'ozel' && (
            <>
              <Girdi etiket="Başlangıç" type="date" value={filtre.bas} max={filtre.bit || undefined} onChange={(o) => { yaz({ ...filtre, bas: o.target.value }); }} />
              <Girdi etiket="Bitiş" type="date" value={filtre.bit} min={filtre.bas || undefined} ipucu="Bu gün de sayılır" hata={hata ?? undefined} onChange={(o) => { yaz({ ...filtre, bit: o.target.value }); }} />
            </>
          )}
        </fieldset>
        <fieldset>
          <legend>Aşama</legend>
          <Dugme aria-pressed={filtre.asama === ''} onClick={() => { yaz({ ...filtre, asama: '' }); }}>Tümü {topla('toplam')}</Dugme>
          {URETIM_AKISI_ASAMALARI.filter((a) => a === filtre.asama || (sayilar?.[a].toplam ?? 0) > 0).map((a) => {
            const { toplam, sorunlu: n } = sayilar?.[a] ?? { toplam: 0, sorunlu: 0 };
            return (
              <Dugme key={a} aria-pressed={filtre.asama === a} simge={n > 0 ? 'alert' : undefined} aria-label={n > 0 ? `${URETIM_AKISI_ASAMA_ADLARI[a]} ${String(toplam)}, ${String(n)} sorunlu` : undefined}
                onClick={() => { yaz({ ...filtre, asama: a }); }}>
                {URETIM_AKISI_ASAMA_ADLARI[a]} {n > 0 ? `${String(n)} / ${String(toplam)}` : toplam}
              </Dugme>
            );
          })}
        </fieldset>
        <fieldset>
          <legend>Sonuç</legend>
          <IsaretKutusu etiket={`Yalnız sorunlu (${String(sorunlu)})`} checked={filtre.sorunlu} onChange={(o) => { yaz({ ...filtre, sorunlu: o.target.checked }); }} />
        </fieldset>
      </SuzgecPaneli>
      {sorunlu > 0 && !filtre.sorunlu && <Dugme simge="alert" className="tc-kf-sorunlu" onClick={() => { yaz({ ...filtre, sorunlu: true }); }}>Sorunlu {sorunlu}</Dugme>}
    </>
  );
}
