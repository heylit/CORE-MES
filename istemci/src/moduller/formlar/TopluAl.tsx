import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SablonAlCevabi, SablonOzeti } from '#paylasilan/sozlesme/formlar.ts';
import { paketDosyasiOku, type PaketFormu } from '#paylasilan/sozlesme/formlar-paket.ts';
import { Bant, Dugme, Ilerleme, Pencere, Rozet, Simge, Tablo, useTelefon, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { AdHucresi } from './AdHucresi.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { useSiraliIs } from './sirali-is.ts';

// Hazır form paketinin klasöründen toplu alma: formlar taslak açılır, var olan numaraya dokunulmaz. Her form ayrı istektir;
// yarıda kalırsa aynı klasör yeniden seçilir, alınmış olanlar atlanır.
type Sonuc = 'alinacak' | 'alindi' | 'atlanir' | 'alinamaz' | 'baska';
interface Satir { dosya: string; no: string; ad: string; bolum: string; sonuc: Sonuc; neden: string | null; form: PaketFormu | null; istek: string }
const SONUC: Record<Sonuc, { ad: string; ton: RozetTonu; sira: number }> = {
  alinamaz: { ad: 'Alınamaz', ton: 'hata', sira: 0 }, alinacak: { ad: 'Alınacak', ton: 'bilgi', sira: 1 }, alindi: { ad: 'Alındı', ton: 'tamam', sira: 2 },
  atlanir: { ad: 'Atlanır', ton: 'pasif', sira: 3 }, baska: { ad: 'Bu adımda alınmaz', ton: 'pasif', sira: 4 },
};

export async function klasorOku(dosyalar: readonly File[], varOlan: ReadonlySet<string>): Promise<Satir[]> {
  const satirlar: Satir[] = [];
  const gorulen = new Set<string>();
  for (const d of dosyalar) {
    const bos = { dosya: d.name, no: '', ad: '', bolum: '', form: null, istek: yeniIstekKimligi() };
    const metin = await d.text().catch(() => null);
    const r = metin === null ? { tur: 'uymaz' as const, neden: 'Dosya okunamadı.' } : paketDosyasiOku(metin);
    if (r.tur === 'uymaz') { satirlar.push({ ...bos, sonuc: 'alinamaz', neden: r.neden }); continue; }
    if (r.tur === 'baska-belge') { satirlar.push({ ...bos, no: r.no, ad: r.ad, sonuc: 'baska', neden: 'Form değil: prosedür, talimat ya da liste.' }); continue; }
    const f = r.form;
    const tekrar = gorulen.has(f.no);
    gorulen.add(f.no);
    satirlar.push({
      ...bos, no: f.no, ad: f.ad, bolum: f.bolumAdi, form: f,
      ...(tekrar ? { sonuc: 'alinamaz', neden: 'Aynı numara klasörde ikinci kez.' } as const
        : varOlan.has(f.no) ? { sonuc: 'atlanir', neden: 'Bu numara kütüphanede var.' } as const : { sonuc: 'alinacak', neden: null } as const),
    });
  }
  return satirlar;
}

const sutunlar = (telefon: boolean): Sutun<Satir>[] => [
  { anahtar: 'no', baslik: 'No', hucre: (s) => s.no || s.dosya, mono: true, kirilmaz: true, kartta: false },
  { anahtar: 'ad', baslik: 'Ad', kartTamSatir: true, hucre: (s) => <AdHucresi ad={s.ad || (telefon ? s.dosya : '')} alt={[telefon ? s.no : null, s.neden]} /> },
  { anahtar: 'bolum', baslik: 'Bölüm', hucre: (s) => s.bolum, kartta: true },
  { anahtar: 'sonuc', baslik: 'Sonuç', hucre: (s) => <Rozet ton={SONUC[s.sonuc].ton}>{SONUC[s.sonuc].ad}</Rozet>, csv: (s) => SONUC[s.sonuc].ad, kartRozet: true },
];

export function TopluAl({ sablonlar, kapat }: { sablonlar: readonly SablonOzeti[]; kapat: () => void }) {
  const istemci = useQueryClient();
  const telefon = useTelefon();
  const [satirlar, satirlarYaz] = useState<Satir[] | null>(null);
  const [okunuyor, okunuyorYaz] = useState(false);
  const { durum, baslat, durdur } = useSiraliIs<Satir>(async (s) => {
    const { no: kod, ...form } = s.form as PaketFormu;
    // Cevabı kaybolan istek aynı kimlikle yeniden gider: ikinci form açılmaz.
    const c = await api.post<SablonAlCevabi>('/formlar/tasarim/al', { kod, ...form }, { istekKimligi: s.istek });
    return { tur: c.durum === 'alindi' ? 'tamam' : 'atlandi', not: c.not };
  }, (h) => hataIletisi(h, 'Form alınamadı.'));

  const sec = async (liste: FileList | null) => {
    const dosyalar = [...(liste ?? [])].filter((d) => d.name.toLowerCase().endsWith('.json'));
    okunuyorYaz(true);
    satirlarYaz(await klasorOku(dosyalar, new Set(sablonlar.map((s) => s.kod))));
    okunuyorYaz(false);
  };
  const al = async () => {
    const sonuc = await baslat((satirlar ?? []).filter((s) => s.sonuc === 'alinacak'));
    satirlarYaz((l) => (l ?? []).map((s) => {
      const r = sonuc.get(s);
      return r === undefined ? s : { ...s, sonuc: r.tur === 'tamam' ? 'alindi' : r.tur === 'atlandi' ? 'atlanir' : 'alinamaz', neden: r.not, form: null };
    }));
    void istemci.invalidateQueries({ queryKey: anahtarlar.tasarimListesi });
    void istemci.invalidateQueries({ queryKey: anahtarlar.kategoriler });
  };
  const sayi = (x: Sonuc) => (satirlar ?? []).filter((s) => s.sonuc === x).length;
  const kalan = sayi('alinacak');
  const alinan = sayi('alindi');
  const bitti = satirlar !== null && !durum.calisiyor && kalan === 0;
  return (
    <Pencere acik kapat={() => { durdur(); kapat(); }} tur="yan" baslik="Klasörden toplu al"
      alt={satirlar === null ? null : durum.calisiyor ? <Dugme onClick={durdur}>Durdur</Dugme> : bitti
        ? <Dugme tur="birincil" simge="check" onClick={kapat}>Bitti</Dugme>
        : <Dugme tur="birincil" simge="download" onClick={() => { void al(); }}>{`${String(kalan)} formu taslak al`}</Dugme>}>
      <div className="tc-frm-yigin">
        {satirlar === null ? (
          <>
            <p>Hazır form paketinin klasörünü seçin. Formlar taslak gelir; var olan formların üstüne yazılmaz.</p>
            {okunuyor ? <p role="status">Dosyalar okunuyor.</p> : (
              <label className="tc-frm-klasor">
                <Simge ad="upload" /> Klasör seç
                <input type="file" multiple ref={(e) => { e?.setAttribute('webkitdirectory', ''); }} onChange={(e) => { void sec(e.target.files); }} />
              </label>
            )}
          </>
        ) : (
          <>
            {durum.calisiyor && (
              <div role="status" className="tc-frm-yigin">
                <span>{`${String(durum.biten)} / ${String(durum.toplam)} form alındı`}</span>
                <Ilerleme deger={durum.biten} en={durum.toplam} etiket="Alınan form" />
              </div>
            )}
            {!durum.calisiyor && durum.kesildi && <Bant ton="uyari">{`Bağlantı ya da oturum kesildi: ${String(alinan)} form alındı, ${String(kalan)} form kaldı. Yeniden basınca kalanlar alınır.`}</Bant>}
            {satirlar.length === 0
              ? <Bant ton="uyari" eylem={<Dugme onClick={() => satirlarYaz(null)}>Başka klasör seç</Dugme>}>Bu klasörde form paketi dosyası yok.</Bant>
              : <p>{(['alindi', 'alinacak', 'atlanir', 'alinamaz', 'baska'] as const).filter((x) => sayi(x) > 0).map((x) => `${SONUC[x].ad}: ${String(sayi(x))}`).join(' · ')}</p>}
            {satirlar.length > 0 && (
              <Tablo<Satir> etiket="Klasördeki belgeler" sutunlar={sutunlar(telefon)} satirAnahtari={(s) => s.istek} kip="kayit"
                satirlar={satirlar.toSorted((a, b) => SONUC[a.sonuc].sira - SONUC[b.sonuc].sira)} />
            )}
          </>
        )}
      </div>
    </Pencere>
  );
}
