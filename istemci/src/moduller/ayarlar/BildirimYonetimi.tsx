import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { CagriYonlendirmeCevabi, CagriYonlendirmeSatiri } from '#paylasilan/sozlesme/bildirim.ts';
import type { CagriEkibi } from '#paylasilan/sozlesme/durus-nedenleri.ts';
import { DurumKutusu, IsaretKutusu, Kart, Secim, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { BildirimMatrisi } from './BildirimMatrisi.tsx';
import { KimAlir } from './KimAlir.tsx';
import type { EpostaBolumu } from './EpostaAyarlari.tsx';
import { EpostaSayfasi } from './SistemAyarlari.tsx';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import './ayarlar.css';

// Sözleşmedeki ad listesi zod'lu dosyadadır; istemci yalnız tip ithal eder, adlar burada tekrarlanır ve tip eksik ekibi yakalar.
const CAGRI_EKIP_ADLARI: Record<CagriEkibi, string> = {
  bakim: 'Bakım', kalite: 'Kalite', malzeme: 'Malzeme', amir: 'Vardiya amiri', ayarci: 'Ayarcı',
};
const EKIP_SIMGELERI: Record<CagriEkibi, SimgeAdi> = { bakim: 'wrench', kalite: 'search', malzeme: 'truck', amir: 'user', ayarci: 'tool' };

interface Degisim { ekip: CagriEkibi; rolIdleri: number[]; surum: number }

const zaman = (deger: string) => new Date(deger).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });

// 4875 a: bildirimin bütün ayarları tek düzey listede (dar ekranda tek seçim); sekme içinde sekme yoktur. Olaylar olay başına kanalları
// (alıcı, ekran ortası, telefon, e-posta, şablon) birlikte gösterir. Her madde bugünkü işlemiyle görünür; yetki modeli değişmez.
// Olaylar tablosu alıcı, gösterim, telefon ve e-posta uçlarından dolar: yalnız kademeli uyarı yöneten kişiye boş kalır, ona gösterilmez.
// 3478-1 a: kademeli uyarı kaynakları olay listesinde tek satırdır (merdiveniyle); ayrı madde yoktur.
type YonetimBolumu = 'olaylar' | 'kim-alir' | 'ekip' | EpostaBolumu;
type YonetimIslemi = 'ayarlar.yaz' | 'bildirim.eposta-yonet' | 'bildirim.kademe-yonet';
interface Madde { anahtar: YonetimBolumu; baslik: string; simge: SimgeAdi; islemler: readonly YonetimIslemi[] }
const EPOSTA_ISLEMI = ['bildirim.eposta-yonet'] as const;
const GRUPLAR: readonly { ad: string; maddeler: readonly Madde[] }[] = [
  { ad: 'Bildirim', maddeler: [
    { anahtar: 'olaylar', baslik: 'Olaylar', simge: 'grid', islemler: ['ayarlar.yaz', 'bildirim.eposta-yonet', 'bildirim.kademe-yonet'] },
    { anahtar: 'kim-alir', baslik: 'Kim alır', simge: 'user', islemler: ['ayarlar.yaz'] },
    { anahtar: 'ekip', baslik: 'Ekip çağrıları', simge: 'users', islemler: ['ayarlar.yaz'] },
  ] },
  { ad: 'E-posta', maddeler: [
    { anahtar: 'sablonlar', baslik: 'Şablonlar', simge: 'edit', islemler: EPOSTA_ISLEMI },
    { anahtar: 'belge', baslik: 'Belge e-postası', simge: 'file', islemler: EPOSTA_ISLEMI },
    { anahtar: 'sunucu', baslik: 'Sunucu', simge: 'mail', islemler: EPOSTA_ISLEMI },
    { anahtar: 'defter', baslik: 'Gönderim defteri', simge: 'list', islemler: EPOSTA_ISLEMI },
  ] },
];
// Eski yer imi: E-posta sekmesi Şablonlar'la açılırdı, kademeli uyarı sekmesi olay listesine girdi (3478-1 a).
const ESKI_SEKME: Record<string, YonetimBolumu> = { eposta: 'sablonlar', kademe: 'olaylar' };

export function BildirimYonetimi() {
  const yetki = useYetki();
  const [sorgu, setSorgu] = useSearchParams();
  const gruplar = GRUPLAR.map((g) => ({ ...g, maddeler: g.maddeler.filter((m) => m.islemler.some((i) => yetki.var(i))) })).filter((g) => g.maddeler.length > 0);
  const gorunen = gruplar.flatMap((g) => g.maddeler);
  const ham = sorgu.get('sekme');
  const istenen = ham !== null ? (ESKI_SEKME[ham] ?? ham) : null;
  const secili = gorunen.find((m) => m.anahtar === istenen) ?? gorunen[0];
  const bolum = secili?.anahtar ?? 'olaylar';
  // Kaydedilmemiş şablon adres değişirken sorulur (KaydedilmemisKorumasi adreseBagli); seçim bu yüzden yalnız adresle değişir.
  const sec = (s: string) => { setSorgu(s === gorunen[0]?.anahtar ? {} : { sekme: s }, { replace: true }); };
  return (
    <div className="tc-eposta tc-bildirim-ayarlari">
      <nav className="tc-bildirim-ayar-listesi" aria-label="Bildirim ayarları">
        {gruplar.map((g) => (
          <div key={g.ad} role="group" aria-label={g.ad}>
            <p className="tc-bildirim-ayar-grubu" aria-hidden="true">{g.ad}</p>
            {g.maddeler.map((m) => (
              <button key={m.anahtar} type="button" className="tc-bildirim-ayar-maddesi" aria-current={m.anahtar === bolum ? 'page' : undefined} onClick={() => { sec(m.anahtar); }}>
                <Simge ad={m.simge} boyut="k" />{m.baslik}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <div className="tc-bildirim-ayar-secimi">
        <Secim
          etiket="Ayar" value={bolum} onChange={(o) => { sec(o.target.value); }}
          secenekler={gruplar.flatMap((g) => g.maddeler.map((m) => ({ deger: m.anahtar, baslik: g.ad === 'E-posta' && m.anahtar !== 'belge' ? `E-posta: ${m.baslik}` : m.baslik })))}
        />
      </div>
      <section className="tc-ayar-bolum" aria-label={secili?.baslik}>
        {bolum === 'olaylar' ? <BildirimMatrisi /> : bolum === 'kim-alir' ? <KimAlir /> : bolum === 'ekip' ? <EkipCagrilari /> : <EpostaSayfasi bolum={bolum} />}
      </section>
    </div>
  );
}

// Operatör bir ekibi çağırınca bildirim seçilen rollerdeki kişilere gider (298 a). Rol yetki vermez, yalnız alıcıyı seçer;
// boş bırakılan ekip kimseye gitmez. Her değişiklik o ekibin sürümüyle yazılır.
function EkipCagrilari() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const liste = useQuery({ queryKey: anahtarlar.cagriYonlendirme, queryFn: () => api.get<CagriYonlendirmeCevabi>('/bildirimler/cagri-yonlendirme') });
  const degisim = useMutation({
    mutationFn: ({ ekip, ...govde }: Degisim) => api.post<CagriYonlendirmeCevabi>(`/bildirimler/cagri-yonlendirme/${ekip}/degistir`, govde),
    onSuccess: (guncel) => {
      istemci.setQueryData(anahtarlar.cagriYonlendirme, guncel);
      bildir('tamam', 'Çağrı alıcıları kaydedildi.');
    },
    onError: (hata) => {
      bildir('hata', hataIletisi(hata, 'Çağrı alıcıları kaydedilemedi.'));
      void liste.refetch();
    },
  });

  if (liste.isPending) return <Kart baslik="Ekip çağrıları"><DurumKutusu durum="yukleniyor" /></Kart>;
  if (liste.isError) {
    return (
      <Kart baslik="Ekip çağrıları">
        <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Çağrı yönlendirmesi alınamadı.')} yenile={() => { void liste.refetch(); }} />
      </Kart>
    );
  }
  const { satirlar, roller } = liste.data;
  const cevir = (s: CagriYonlendirmeSatiri, rolId: number, secili: boolean) => {
    const rolIdleri = secili ? [...s.rolIdleri, rolId] : s.rolIdleri.filter((r) => r !== rolId);
    degisim.mutate({ ekip: s.ekip, rolIdleri, surum: s.surum });
  };

  return (
    <Kart baslik="Ekip çağrıları">
      <p className="tc-ayar-aciklama">
        Operatör bir ekibi çağırınca bildirim seçili rollerdeki kişilere gider. Rol seçmek yetki vermez; boş bırakılan ekibin çağrısı kimseye gitmez.
      </p>
      <ul className="tc-ayarlar" aria-label="Ekip çağrıları">
        {satirlar.map((s) => (
          <li key={s.ekip} className="tc-ayar tc-cagri-ekibi">
            <div className="tc-ayar-metin">
              <p className="tc-ayar-baslik"><Simge ad={EKIP_SIMGELERI[s.ekip]} boyut="k" /> {CAGRI_EKIP_ADLARI[s.ekip]}</p>
              <p className="tc-ayar-aciklama">
                {s.rolIdleri.length === 0 ? 'Kimseye gitmiyor' : `${s.rolIdleri.length} rol`}
                {s.degistiren !== null && ` · ${s.degistiren.ad ?? 'Silinmiş kişi'}, ${zaman(s.degistirildi)}`}
              </p>
            </div>
            <div className="tc-cagri-rolleri" role="group" aria-label={`${CAGRI_EKIP_ADLARI[s.ekip]} alıcı rolleri`}>
              {roller.map((r) => (
                <IsaretKutusu
                  key={r.id}
                  etiket={r.ad}
                  checked={s.rolIdleri.includes(r.id)}
                  disabled={degisim.isPending}
                  onChange={(o) => { cevir(s, r.id, o.target.checked); }}
                />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </Kart>
  );
}
