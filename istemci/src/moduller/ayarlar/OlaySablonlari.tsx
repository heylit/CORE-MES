import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  EpostaOlayKopyalaCevabi, EpostaOlayKopyalaGovdesi, EpostaOlayOnizlemeCevabi, EpostaOzelSablonu, EpostaTetikleyiciDegistirGovdesi, EpostaTetikleyicileriCevabi,
  EpostaTetikleyiciSatiri,
} from '#paylasilan/sozlesme/bildirim-eposta.ts';
import {
  EPOSTA_AKISLARI, EPOSTA_AKIS_ADLARI, EPOSTA_OLAY_SABLONLARI, olayGrubu, olaySablonuAdi, type EpostaAkisi, type EpostaOlaySablonu,
} from '#paylasilan/sozlesme/eposta-olay-sablonlari.ts';
import { AcilirBolum, Dugme, DurumKutusu, OnayPenceresi, Rozet, Simge, YalitilmisCerceve, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { ANAHTAR, SIMGE } from './eposta-ortak.ts';

// 4686: olayların hazır şablonları (tür ve varyant). Burada yalnız görülür; değişecek olanın kopyası özel şablon açılıp olaya atanır.
const olayAnahtari = (o: EpostaOlaySablonu): string => (o.varyant === undefined ? o.tur : `${o.tur}#${o.varyant}`);
const GRUPLAR = (Object.keys(EPOSTA_AKISLARI) as EpostaAkisi[]).map((g) => ({ grup: g, olaylar: EPOSTA_OLAY_SABLONLARI.filter((o) => olayGrubu(o) === g) }));
export const ILK_OLAY = olayAnahtari(EPOSTA_OLAY_SABLONLARI[0] as EpostaOlaySablonu);

type Olaylar = readonly EpostaTetikleyiciSatiri[];

export function OlaySablonListesi({ secili, sec, olaylar }: { secili: string | null; sec: (anahtar: string) => void; olaylar: Olaylar }) {
  const ozelli = new Set(olaylar.filter((o) => o.sablonId !== null).map((o) => o.tur as string));
  return (
    <section className="tc-eposta-olay-gruplari" aria-label="Olay şablonları">
      <h3 className="tc-eposta-liste-basligi">Olay şablonları</h3>
      {GRUPLAR.map(({ grup, olaylar: grubunki }) => (
        <AcilirBolum key={grup} baslik={EPOSTA_AKIS_ADLARI[grup]} sayi={grubunki.length} ilkAcik={grubunki.some((o) => olayAnahtari(o) === secili)}>
          <ul className="tc-eposta-sablon-listesi" aria-label={EPOSTA_AKIS_ADLARI[grup]}>
            {grubunki.map((o) => (
              <li key={olayAnahtari(o)}>
                <button type="button" className="tc-eposta-sablon-secimi" aria-current={secili === olayAnahtari(o) || undefined} onClick={() => { sec(olayAnahtari(o)); }}>
                  <Simge ad={SIMGE[o.simge]} boyut="k" />
                  <span>
                    <span className="tc-eposta-sablon-adi">{olaySablonuAdi(o)}</span>
                    <span className="tc-ayar-aciklama">{o.sinif === 'is' ? 'İş bekler' : 'Haber'}{ozelli.has(o.tur) ? ' · özel şablonlu' : ''}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </AcilirBolum>
      ))}
    </section>
  );
}

const kanalGovdesi = (t: EpostaTetikleyiciSatiri): EpostaTetikleyiciDegistirGovdesi => ({
  eposta: t.eposta, zaman: t.zaman, tekrarGun: t.tekrarGun, tekrarEnCok: t.tekrarEnCok, yukseltGun: t.yukseltGun,
  yukseltRolIdleri: t.yukseltRolIdleri, yukseltKisiIdleri: t.yukseltKisiIdleri, sablonId: null, surum: t.surum,
});

export function OlaySablonu({ anahtar, gosterilsin, olaylar, ozel, ozeleGec }: {
  // Listeden seçilince true: dar ekranda ayrıntı uzun listenin altındadır, görünür yere kaydırılır.
  anahtar: string; gosterilsin: boolean; olaylar: Olaylar; ozel: readonly EpostaOzelSablonu[]; ozeleGec: (id: number) => void;
}) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [onay, setOnay] = useState(false);
  const kok = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!gosterilsin || kok.current === null) return;
    const { top } = kok.current.getBoundingClientRect();
    if (top < 0 || top > window.innerHeight / 2) kok.current.scrollIntoView({ block: 'start' });
  }, [gosterilsin]);
  const o = EPOSTA_OLAY_SABLONLARI.find((x) => olayAnahtari(x) === anahtar) as EpostaOlaySablonu;
  const kardesler = EPOSTA_OLAY_SABLONLARI.filter((x) => x.tur === o.tur && x !== o);
  const ayar = olaylar.find((x) => x.tur === o.tur);
  const atanan = ayar?.sablonId == null ? undefined : ozel.find((x) => x.id === ayar.sablonId);
  const onizleme = useQuery({
    queryKey: ANAHTAR.olayOnizleme(anahtar),
    queryFn: () => api.get<EpostaOlayOnizlemeCevabi>(`/bildirimler/eposta/olay-sablonlari/onizle?tur=${encodeURIComponent(o.tur)}${o.varyant === undefined ? '' : `&varyant=${encodeURIComponent(o.varyant)}`}`),
  });
  const hataVar = (mesaj: string) => (h: unknown) => {
    setOnay(false);
    bildir('hata', hataIletisi(h, mesaj));
    void istemci.invalidateQueries({ queryKey: ANAHTAR.tetikleyiciler });
  };
  const kopyala = useMutation({
    mutationFn: (surum: number | null) => api.post<EpostaOlayKopyalaCevabi>('/bildirimler/eposta/olay-sablonlari/kopyala', {
      tur: o.tur as EpostaOlayKopyalaGovdesi['tur'], varyant: o.varyant ?? null, surum,
    } satisfies EpostaOlayKopyalaGovdesi),
    onSuccess: (r) => {
      istemci.setQueryData(ANAHTAR.sablonlar, r.sablonlar);
      void istemci.invalidateQueries({ queryKey: ANAHTAR.tetikleyiciler });
      bildir('tamam', 'Kopya açıldı ve olaya atandı; metnini değiştirebilirsin.');
      ozeleGec(r.sablonId);
    },
    onError: hataVar('Şablon kopyalanamadı.'),
  });
  const geriDon = useMutation({
    mutationFn: (t: EpostaTetikleyiciSatiri) => api.post<EpostaTetikleyicileriCevabi>(`/bildirimler/eposta/tetikleyiciler/${t.tur}/degistir`, kanalGovdesi(t)),
    onSuccess: (r) => {
      istemci.setQueryData(ANAHTAR.tetikleyiciler, r);
      void istemci.invalidateQueries({ queryKey: ANAHTAR.sablonlar });
      bildir('tamam', 'Olay hazır şablonuna döndü; özel şablon listede durur.');
    },
    onError: hataVar('Olay hazır şablonuna döndürülemedi.'),
  });
  return (
    <div ref={kok} className="tc-eposta-olay-sablonu">
      <div className="tc-eposta-olay-basi">
        <h3 className="tc-eposta-baslik">{olaySablonuAdi(o)}</h3>
        {ayar && <Rozet ton={ayar.eposta ? 'tamam' : 'pasif'}>{ayar.eposta ? `E-posta açık · ${ayar.zaman === 'ozet' ? 'günlük özette' : 'hemen'}` : 'E-posta kapalı'}</Rozet>}
      </div>
      {ayar && !ayar.eposta && <p className="tc-ayar-aciklama">Bu olay e-posta göndermiyor; Olaylar sekmesindeki E-posta anahtarıyla açılır.</p>}
      {ayar?.eposta === true && ayar.zaman === 'ozet' && <p className="tc-ayar-aciklama">Günlük özette her kayıt tek satırdır; aşağıdaki e-posta yalnız gönderim &quot;hemen&quot; seçilirse gider.</p>}
      {atanan && <p className="tc-ayar-aciklama">{`Bu olaya "${atanan.ad}" şablonu atanmış; aşağıdaki, olayın hazır şablonudur.`}</p>}
      <div className="tc-eposta-eylemler">
        {atanan ? (
          <>
            <Dugme simge="rotate" yukleniyor={geriDon.isPending} onClick={() => { if (ayar) geriDon.mutate(ayar); }}>Hazır şablona dön</Dugme>
            <Dugme tur="birincil" simge="edit" onClick={() => { ozeleGec(atanan.id); }}>Özel şablonu düzenle</Dugme>
          </>
        ) : (
          <Dugme
            tur="birincil"
            simge="edit"
            disabled={ayar === undefined}
            yukleniyor={kopyala.isPending}
            onClick={() => { if (kardesler.length > 0) setOnay(true); else kopyala.mutate(ayar?.surum ?? null); }}
          >
            Kopyala ve düzenle
          </Dugme>
        )}
      </div>
      <section className="tc-eposta-onizleme tc-eposta-olay-onizleme" aria-label="Ön izleme">
        {onizleme.isPending && <DurumKutusu durum="yukleniyor" />}
        {onizleme.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(onizleme.error, 'Ön izleme alınamadı.')} yenile={() => { void onizleme.refetch(); }} />}
        {onizleme.data && (
          <>
            <p className="tc-eposta-onizleme-konu"><Simge ad="mail" boyut="k" /> {onizleme.data.konu}</p>
            <YalitilmisCerceve baslik="E-posta ön izlemesi" sinif="tc-eposta-olay-cerceve" sayfa={onizleme.data.html} />
          </>
        )}
        <p className="tc-ayar-aciklama">
          Değerler örnektir; malzeme listesinin sütunları olaya göre değişir. Dış posta servisinde firma ve malzeme adları yalnız Sunucu sekmesindeki ayrıntı ayarı açıkken yazılır.
        </p>
      </section>
      {onay && (
        <OnayPenceresi
          acik
          baslik="Bu olayın birden çok e-postası var"
          onayMetni="Kopyala ve düzenle"
          yukleniyor={kopyala.isPending}
          onayla={() => { kopyala.mutate(ayar?.surum ?? null); }}
          vazgec={() => { setOnay(false); }}
        >
          <p>{`Özel şablon şu e-postaların da yerine geçer: ${kardesler.map(olaySablonuAdi).join('; ')}.`}</p>
        </OnayPenceresi>
      )}
    </div>
  );
}
