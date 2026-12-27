import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { YonetimAlCevabi } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { YONETIM_BELGESI_TUR_ADLARI, type YonetimBelgesiTuru } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { Bant, Dugme, DurumKutusu, Ilerleme, IsaretKutusu, Pencere, Rozet, Secim, Simge, Tablo, useTelefon, type RozetTonu, type Sutun } from '../../../ortak/arayuz/index.ts';
import { api } from '../../../ortak/veri/api.ts';
import { AdHucresi } from '../AdHucresi.tsx';
import { anahtarlar } from '../anahtarlar.ts';
import { useSiraliIs } from '../sirali-is.ts';
import { useBelgeSecenekleri } from '../veri.ts';
import { komutHatasi } from './BelgePencereleri.tsx';
import { TUR_SECENEKLERI } from './BilgiAlanlari.tsx';
import { BOS_KITLE, KimGorurAlani, kitleMetni, tamKitle, type KitleTaslagi } from './KimGorur.tsx';
import { belgeKlasoruOku, dosyaGunu, type AlmaSatiri, type AlmaSonucu } from './belge-klasoru.ts';
import { pdfYukle } from './pdf-sec.ts';

// Prosedür ve talimat klasöründen toplu alma: her dosya ayrı istektir ve taslak gelir. Yarıda kalırsa aynı klasör yeniden seçilir;
// dosyası değişmeyen belge "Zaten var" der, değişen yeni sürüm taslağı olur.
const SONUC: Record<AlmaSonucu, { ad: string; ton: RozetTonu; sira: number }> = {
  alinamaz: { ad: 'Alınamaz', ton: 'hata', sira: 0 }, alinacak: { ad: 'Alınacak', ton: 'bilgi', sira: 1 }, alindi: { ad: 'Alındı', ton: 'tamam', sira: 2 },
  'yeni-surum': { ad: 'Yeni sürüm taslağı', ton: 'tamam', sira: 3 }, vardi: { ad: 'Zaten var', ton: 'pasif', sira: 4 },
};
const SIRA = ['alindi', 'yeni-surum', 'alinacak', 'vardi', 'alinamaz'] as const;

export function BelgeTopluAl({ kapat }: { kapat: () => void }) {
  const istemci = useQueryClient();
  const telefon = useTelefon();
  const secenekler = useBelgeSecenekleri();
  const bolumler = secenekler.data?.bolumler;
  const [satirlar, satirlarYaz] = useState<AlmaSatiri[] | null>(null);
  const [tur, turYaz] = useState<YonetimBelgesiTuru | null>(null);
  const [bolum, bolumYaz] = useState<number | null>(null);
  const [dosyaTarihi, dosyaTarihiYaz] = useState(false);
  const [kitleTaslagi, kitleYaz] = useState<KitleTaslagi>(BOS_KITLE);
  const kitle = tamKitle(kitleTaslagi);
  const { durum, baslat, durdur } = useSiraliIs<AlmaSatiri>(async (s) => {
    const c = await api.post<YonetimAlCevabi>('/yonetim-belgeleri/al', {
      numara: s.numara, ad: s.ad, tur: s.tur ?? tur, bolumId: s.bolumId ?? bolum, ...await pdfYukle(s.dosya), revNo: s.revNo, revTarihi: dosyaTarihi ? dosyaGunu(s.dosya) : null, ...kitle,
    }, { istekKimligi: s.istek });
    return { tur: c.durum === 'alinmadi' ? 'olmadi' : c.durum === 'vardi' ? 'atlandi' : 'tamam', not: c.durum === 'yeni-surum' ? 'Dosyası değişmiş; yeni sürüm taslağı eklendi. Kim gördüğü değişmedi.' : c.not };
  }, (h) => komutHatasi(h, 'Belge alınamadı.'));

  const al = async () => {
    const sonuc = await baslat((satirlar ?? []).filter((s) => s.sonuc === 'alinacak'));
    satirlarYaz((l) => (l ?? []).map((s) => {
      const r = sonuc.get(s);
      if (r === undefined) return s;
      return { ...s, sonuc: r.tur === 'olmadi' ? 'alinamaz' : r.tur === 'atlandi' ? 'vardi' : r.not === null ? 'alindi' : 'yeni-surum', neden: r.not };
    }));
    void istemci.invalidateQueries({ queryKey: anahtarlar.belgeler });
  };
  const say = (x: AlmaSonucu) => (satirlar ?? []).filter((s) => s.sonuc === x).length;
  const kalanlar = (satirlar ?? []).filter((s) => s.sonuc === 'alinacak');
  const tursuz = kalanlar.filter((s) => s.tur === null).length;
  const bolumsuz = kalanlar.filter((s) => s.bolumId === null).length;
  const bitti = satirlar !== null && !durum.calisiyor && kalanlar.length === 0;
  const bolumAdi = (s: AlmaSatiri) => bolumler?.find((b) => b.id === (s.bolumId ?? bolum))?.ad ?? null;
  const turAdi = (s: AlmaSatiri) => { const t = s.tur ?? tur; return t === null ? null : YONETIM_BELGESI_TUR_ADLARI[t]; };
  const sutunlar: Sutun<AlmaSatiri>[] = [
    { anahtar: 'no', baslik: 'No', hucre: (s) => s.numara, mono: true, kirilmaz: true, kartta: false },
    { anahtar: 'ad', baslik: 'Ad', kartTamSatir: true, hucre: (s) => <AdHucresi ad={s.ad} alt={[telefon ? s.numara : null, s.neden]} /> },
    { anahtar: 'tur', baslik: 'Tür', hucre: turAdi, kartta: true },
    { anahtar: 'bolum', baslik: 'Bölüm', hucre: bolumAdi, kartta: true },
    { anahtar: 'rev', baslik: 'Rev', hucre: (s) => s.revNo, kartta: false },
    { anahtar: 'sonuc', baslik: 'Sonuç', kartRozet: true, csv: (s) => SONUC[s.sonuc].ad, hucre: (s) => <Rozet ton={SONUC[s.sonuc].ton}>{SONUC[s.sonuc].ad}</Rozet> },
  ];
  return (
    <Pencere acik kapat={() => { durdur(); kapat(); }} tur="yan" baslik="Klasörden belge al"
      alt={satirlar === null ? null : durum.calisiyor ? <Dugme onClick={durdur}>Durdur</Dugme> : bitti
        ? <Dugme tur="birincil" simge="check" onClick={kapat}>Bitti</Dugme>
        : <Dugme tur="birincil" simge="download" disabled={kitle === null || (tursuz > 0 && tur === null) || (bolumsuz > 0 && bolum === null)} onClick={() => { void al(); }}>{`${String(kalanlar.length)} belgeyi taslak al`}</Dugme>}>
      <div className="tc-frm-yigin">
        {satirlar === null ? (
          <>
            <p>Prosedür ve talimatların PDF klasörünü seçin. Numara, ad ve bölüm dosya adından okunur; belgeler taslak gelir. Word ve Excel alınmaz.</p>
            {bolumler === undefined
              ? <DurumKutusu durum={secenekler.isError ? 'hata' : 'yukleniyor'} mesaj={secenekler.isError ? 'Bölümler alınamadı' : 'Bölümler yükleniyor'} />
              : (
                <label className="tc-frm-klasor">
                  <Simge ad="upload" /> Klasör seç
                  <input type="file" multiple ref={(e) => { e?.setAttribute('webkitdirectory', ''); }} onChange={(e) => satirlarYaz(belgeKlasoruOku([...(e.target.files ?? [])], bolumler))} />
                </label>
              )}
          </>
        ) : (
          <>
            {durum.calisiyor && (
              <div role="status" className="tc-frm-yigin">
                <span>{`${String(durum.biten)} / ${String(durum.toplam)} belge işlendi`}</span>
                <Ilerleme deger={durum.biten} en={durum.toplam} etiket="İşlenen belge" />
              </div>
            )}
            {!durum.calisiyor && durum.kesildi && <Bant ton="uyari">{`Bağlantı ya da oturum kesildi; ${String(kalanlar.length)} belge kaldı. Yeniden basınca kalanlar alınır.`}</Bant>}
            {satirlar.length === 0
              ? <Bant ton="uyari" eylem={<Dugme onClick={() => satirlarYaz(null)}>Başka klasör seç</Dugme>}>Bu klasörde dosya yok.</Bant>
              : <p>{SIRA.filter((x) => say(x) > 0).map((x) => `${SONUC[x].ad}: ${String(say(x))}`).join(' · ')}</p>}
            {/* Başlayan almada seçim değişmez: cevabı kaybolan istek aynı içerikle yinelenir. */}
            {durum.toplam > 0 && kitle !== null && <p><strong>Kim görür: </strong>{kitleMetni(kitle)}</p>}
            {!durum.calisiyor && kalanlar.length > 0 && (
              <>
                {durum.toplam === 0 && <KimGorurAlani kitle={kitleTaslagi} yaz={kitleYaz} ipucu="Bu klasörden açılan yeni belgelerin hepsine yazılır. Zaten kayıtlı belgenin kim gördüğü değişmez." />}
                {tursuz > 0 && <Secim etiket={`Türü okunamayan ${String(tursuz)} belge`} required bosSecenek="Tür seçin" value={tur ?? ''} secenekler={TUR_SECENEKLERI} onChange={(e) => turYaz((e.target.value || null) as YonetimBelgesiTuru | null)} />}
                {bolumsuz > 0 && <Secim etiket={`Bölümü okunamayan ${String(bolumsuz)} belge`} required bosSecenek="Bölüm seçin" value={bolum === null ? '' : String(bolum)}
                  secenekler={(bolumler ?? []).map((b) => ({ deger: String(b.id), baslik: b.ad }))} onChange={(e) => bolumYaz(Number(e.target.value) || null)} />}
                <IsaretKutusu etiket="Revizyon tarihi olarak dosyanın değişiklik gününü yaz" checked={dosyaTarihi} onChange={(e) => dosyaTarihiYaz(e.target.checked)} />
                {!dosyaTarihi && <p className="tc-frm-soluk">Seçilmezse tarih boş gelir ve onaya göndermeden önce yazılır.</p>}
              </>
            )}
            {satirlar.length > 0 && (
              <Tablo<AlmaSatiri> etiket="Klasördeki belgeler" sutunlar={sutunlar} satirAnahtari={(s) => s.istek} kip="kayit"
                satirlar={satirlar.toSorted((a, b) => SONUC[a.sonuc].sira - SONUC[b.sonuc].sira)} />
            )}
          </>
        )}
      </div>
    </Pencere>
  );
}
