import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { LogoBelgeAramasi, SayfaBasligi, useBildirim } from '../../../ortak/arayuz/index.ts';
import { api } from '../../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { TalepAlmaPaneli } from '../ekran/TalepLogodanAl.tsx';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { LogoSenkronDugmesi } from '../../logo/disari.ts';
import { useOnTalepYoksay } from './OnTalepler.tsx';
import { TalepListesi } from './TalepListesi.tsx';
import { TalepSayfasi } from './TalepSayfasi.tsx';
import { useTalepFormu } from './TalepFormu.tsx';
import { HEPSI, SURE, anahtarlar, cagri } from './ortak.ts';
import './talep.css';

// 4414 (kullanıcı yazısı 12.12): Taleplerim ayrı sayfa değildir; Satın Alma'nın Talepler maddesi herkesin tek sayfasıdır. Ön talepler ve
// bütün talepler tek tabloda (TalepListesi); yeni talep ve düzenleme form penceresinde açılır.
// Talebe basınca talebin sayfası listenin yerine gelir ("Taleplere dön" ile geri).
export function TaleplerimSayfasi() {
  const [secili, seciliYaz] = useState<string | null>(null);
  const form = useTalepFormu();
  const [adres, adresYaz] = useSearchParams();
  useEffect(() => {
    const talep = adres.get('talep');
    if (talep === null) return;
    seciliYaz(talep);
    adresYaz((eski) => { const y = new URLSearchParams(eski); y.delete('talep'); y.delete('bolum'); return y; }, { replace: true });
  }, [adres, adresYaz]);
  const talepler = useQuery({
    queryKey: [...anahtarlar.taleplerim(HEPSI), 'hepsi'],
    queryFn: () => cagri.get('/satin-alma-taleplerim', { sorgu: { sinir: HEPSI, kapsam: 'hepsi' }, ...SURE }),
  });
  const islemler = useOturum().data?.islemler ?? [];
  const talepAcar = islemler.includes('satin-alma.talep-ac');
  // 4507 (madde 3): ön talep talep açanındır; satın alma işi yürüten (satin-alma.yaz) görmez ve çevirmez (sunucu da aynı kuralla boş döner).
  const onTalepGorur = talepAcar && !islemler.includes('satin-alma.yaz');
  const onTalepler = useQuery({ queryKey: anahtarlar.onTalepler, queryFn: () => cagri.get('/satin-alma-on-talepleri', SURE), enabled: onTalepGorur });
  const yoksay = useOnTalepYoksay();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const yazar = islemler.includes('satin-alma.yaz');
  // 4268: Logo belge aramasında "al" yalnız yazana ve arama açıkken; "Logo'da ara" satın alma okuyucuda (bugünkü Talepler başlığı aynen).
  const okur = islemler.some((i) => i === 'satin-alma.oku' || i === 'satin-alma.yaz' || i === 'satin-alma.onayla');
  const logoAramaAcik = useQuery({
    queryKey: ['logo', 'belge-arama-durumu'], queryFn: () => api.get<{ acik: boolean }>('/logo/belge-arama-durumu'), staleTime: 60_000, retry: false, enabled: yazar,
  }).data?.acik === true;
  const birlestir = (l: readonly { id: string }[]) => {
    void cagri.post('/satin-alma-talepleri/birlestir', { govde: { id: yeniIstekKimligi(), talepIdleri: l.map((t) => t.id) }, ...SURE })
      .then((c) => { bildir('tamam', `${c.no} birleşik talebi açıldı.`); void istemci.invalidateQueries({ queryKey: anahtarlar.taleplerim(HEPSI) }); })
      .catch((h: unknown) => bildir('hata', h instanceof Error && h.message ? h.message : 'Birleştirilemedi.'));
  };
  // 4458 (kullanıcı 13.12): "Logodan al" düğmesi kalktı; yazan, Logo durumunun yanındaki "Logo'dan yenile" ile turu hemen ister.
  const listeyiTazele = useCallback(() => { void istemci.invalidateQueries({ queryKey: anahtarlar.taleplerim(HEPSI) }); }, [istemci]);
  const liste = talepler.data?.talepler ?? [];
  // 4419 S3: Logo senkronu şeridindeki "son alınanlar" bağlantısı (?talepNo=) o talebi adresle açar (satın almada merkezin ayrıntısı).
  // Talepler yüklenince bulunur; bilinmeyen numara adresi değiştirmez.
  const istenenNo = adres.get('talepNo');
  const hedefTalep = istenenNo === null ? undefined : liste.find((t) => t.no === istenenNo)?.id;
  useEffect(() => {
    if (hedefTalep !== undefined) adresYaz({ talep: hedefTalep }, { replace: true });
  }, [hedefTalep, adresYaz]);
  const acik = secili === null ? null : liste.find((t) => t.id === secili) ?? null;
  if (acik) {
    return (
      <div className="sa-talep">
        <TalepSayfasi t={acik} geri={() => seciliYaz(null)} duzenle={form.duzenle} />
        {form.pencere}
      </div>
    );
  }
  return (
    <div className="sa-talep">
      <SayfaBasligi baslik="Talepler" simge="list"
        {...(talepAcar ? { birincil: { etiket: 'Yeni talep', simge: 'plus' as const, yap: () => form.yeni() } } : {})}
        {...(okur ? { ek: <><LogoSenkronDugmesi tur="satin-alma-talebi" {...(yazar ? { yenilendi: listeyiTazele } : {})} /><LogoBelgeAramasi tur="talep" alma={yazar && logoAramaAcik ? (q) => <TalepAlmaPaneli aranan={q} /> : undefined} /></> } : {})} />
      <TalepListesi talepler={liste} onTalepler={onTalepGorur ? (onTalepler.data?.onTalepler ?? []) : []} yukleniyor={talepler.isPending}
        sec={(t) => seciliYaz(t.id)} cevir={onTalepGorur ? (l) => form.yeni(l) : null} yoksay={onTalepGorur ? yoksay.ac : null} birlestir={yazar ? birlestir : null} />
      {form.pencere}
      {yoksay.pencere}
    </div>
  );
}
