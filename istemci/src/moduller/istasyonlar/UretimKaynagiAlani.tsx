import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GecisDegistirCevabi, GecisDegistirGovdesi } from '#paylasilan/sozlesme/smartes.ts';
import {
  kaynakKutulari, kaynakMetni, kutulardanKaynak, type KaynakKutulari, type SmartesUretimKaynagi,
} from '#paylasilan/sozlesme/uretim-kaynagi-sabitleri.ts';
import { Bant, Dugme, DurumKutusu, IsaretKutusu, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';

// 4248 K: üretim kaynağı İstasyonlar'da seçilir (istasyon varsayılan, makine istisna): Terminal, SmartES ve Elle'den bir ya da birkaçı.
// Yazma SmartES geçiş komutudur (önizleme, geçerlilik, süren iş denetimi tek yerde); yetki bugünkü gibi ayarlar.yaz.
interface Ozellikler {
  istasyonId: number;
  makineId: number | null;
  kod: string;
  // Makinede null: istasyona uyar.
  kaynak: SmartesUretimKaynagi | null;
  elle: boolean | null;
  istasyonKaynagi: { kaynak: SmartesUretimKaynagi; elle: boolean } | null;
}

export function UretimKaynagiAlani(p: Ozellikler) {
  const yazabilir = useOturum().data?.islemler.includes('ayarlar.yaz') === true;
  const [acik, acikYaz] = useState(false);
  const metin = p.kaynak === null
    ? `İstasyona uy${p.istasyonKaynagi === null ? '' : ` (${kaynakMetni(p.istasyonKaynagi.kaynak, p.istasyonKaynagi.elle)})`}`
    : kaynakMetni(p.kaynak, p.elle ?? p.istasyonKaynagi?.elle ?? false);
  return (
    <div className="tc-form-tam tc-ist-kaynak">
      <span className="tc-ist-kaynak-etiket">Üretim kaynağı</span>
      <span className="tc-ist-kaynak-deger">{metin}</span>
      {yazabilir && <Dugme simge="route" onClick={() => { acikYaz(true); }}>Değiştir</Dugme>}
      {acik && <UretimKaynagiPaneli {...p} kapat={() => { acikYaz(false); }} />}
    </div>
  );
}

function UretimKaynagiPaneli({ istasyonId, makineId, kod, kaynak, elle, istasyonKaynagi, kapat }: Ozellikler & { kapat: () => void }) {
  const qc = useQueryClient();
  const { bildir } = useBildirim();
  const makineMi = makineId !== null;
  const ilkUy = makineMi && kaynak === null;
  const ilk: KaynakKutulari = kaynak === null
    ? (istasyonKaynagi === null ? { terminal: true, smartes: false, elle: true } : kaynakKutulari(istasyonKaynagi.kaynak, istasyonKaynagi.elle))
    : kaynakKutulari(kaynak, elle ?? istasyonKaynagi?.elle ?? false);
  const [uy, uyYaz] = useState(ilkUy);
  const [kutular, kutularYaz] = useState<KaynakKutulari>(ilk);
  const degisti = uy !== ilkUy || (!uy && (kutular.terminal !== ilk.terminal || kutular.smartes !== ilk.smartes || kutular.elle !== ilk.elle));
  const bos = !uy && !kutular.terminal && !kutular.smartes && !kutular.elle;
  const govde = (onizleme: boolean): GecisDegistirGovdesi => {
    const s = kutulardanKaynak(kutular);
    return { istasyonId, makineId, kaynak: uy ? null : s.kaynak, elle: uy ? null : s.elle, onizleme };
  };
  const onizleme = useQuery({
    // Önizleme anahtarı istasyon listesinin altında değil: Uygula sonrası liste yenilenirken önizleme yeniden istenmez.
    queryKey: ['uretim-kaynagi-onizleme', istasyonId, makineId, uy, kutular],
    queryFn: () => api.post<GecisDegistirCevabi>('/smartes/gecis/degistir', govde(true)),
    enabled: degisti && !bos,
    // Önizleme süren işi anlık okur: aynı seçime dönünce eski cevap (bitmiş iş) gösterilmez.
    staleTime: 0, gcTime: 0,
  });
  const uygula = useMutation({
    mutationFn: () => api.post<GecisDegistirCevabi>('/smartes/gecis/degistir', govde(false)),
    onSuccess: (c) => {
      bildir('tamam', c.uygulandi ? 'Üretim kaynağı değişti.' : 'Kaynak zaten bu değerdeydi.');
      void qc.invalidateQueries({ queryKey: anahtarlar.hepsi });
      void qc.invalidateQueries({ queryKey: ['smartes'] });
      kapat();
    },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Kaynak değiştirilemedi')); },
  });
  const kutu = (ad: keyof KaynakKutulari) => (o: { target: { checked: boolean } }) => { kutularYaz((k) => ({ ...k, [ad]: o.target.checked })); };
  const c = onizleme.data;
  const surenIs = c?.etkilenen.filter((e) => e.calisanIs !== null && e.once !== e.sonra && (e.once === 'ikisi' || e.sonra === 'ikisi')) ?? [];
  return (
    <Pencere
      acik kapat={kapat}
      baslik={`Üretim kaynağı · ${kod}`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={uygula.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" yukleniyor={uygula.isPending} disabled={!degisti || bos || surenIs.length > 0} onClick={() => { uygula.mutate(); }}>
            Uygula
          </Dugme>
        </>
      )}
    >
      <div className="tc-ist-kaynak-form">
        {makineMi && (
          <IsaretKutusu etiket={`İstasyona uy${istasyonKaynagi === null ? '' : ` (${kaynakMetni(istasyonKaynagi.kaynak, istasyonKaynagi.elle)})`}`}
            checked={uy} onChange={(o) => { uyYaz(o.target.checked); }} />
        )}
        <fieldset className="tc-ist-kaynak-kutular" disabled={uy}>
          <legend>Üretim girişi nereden gelir</legend>
          <IsaretKutusu etiket="Terminal" checked={kutular.terminal} onChange={kutu('terminal')} />
          <IsaretKutusu etiket="SmartES" checked={kutular.smartes} onChange={kutu('smartes')} />
          <IsaretKutusu etiket="Elle (Kayıtlar sayfasında Üretim ekle)" checked={kutular.elle} onChange={kutu('elle')} />
        </fieldset>
        <p className="tc-ist-kaynak-not">
          Terminal ve SmartES birlikte seçilirse bir çalışmanın sayımı tek kaynaktan gelir; öteki kaynağın sayımı reddedilir.
          Uygula hemen geçerlidir; formun Kaydet'i gerekmez.
        </p>
        {bos && <Bant ton="hata" rol="alert">En az bir kaynak seçin.</Bant>}
        {degisti && !bos && onizleme.isPending && <DurumKutusu durum="yukleniyor" />}
        {onizleme.isError && <Bant ton="hata" rol="alert">{hataIletisi(onizleme.error, 'Önizleme alınamadı')}</Bant>}
        {c && (
          <Bant ton={surenIs.length > 0 ? 'hata' : 'uyari'} rol={surenIs.length > 0 ? 'alert' : undefined}>
            {c.etkilenen.length === 0 ? 'Etkin kaynağı değişen makine yok.' : (
              `Etkilenen: ${c.etkilenen.map((e) => `${e.kod} (${kaynakMetni(e.once, e.elleOnce)} → ${kaynakMetni(e.sonra, e.elleSonra)}${e.calisanIs === null ? '' : `, çalışan iş ${e.calisanIs}`})`).join(', ')}.`
              + (surenIs.length > 0 ? ' Terminal + SmartES geçişi süren işi olan makinede yapılamaz; iş bitince değiştirin.' : '')
              + (c.bekleyenOnay > 0 ? ` Bekleyen ${c.bekleyenOnay} SmartES adet onayı kuyrukta kalır (onaylanamaz, reddedilir).` : '')
            )}
          </Bant>
        )}
      </div>
    </Pencere>
  );
}
