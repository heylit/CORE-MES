import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { alinamayanKaynaklar, EksikKaynaklar, gelmeyenKaynaklar, SayfaBasligi, useBildirim, type EkranKaynagi } from '../../../ortak/arayuz/index.ts';
import { yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { LogoSenkronDugmesi, useLogoBekleyenleri } from '../../logo/disari.ts';
import { useLogoDegisinceYenile } from '../ekran/logo-satiri.tsx';
import { LogoTalepBelgesi } from './LogoTalepBelgesi.tsx';
import { useOnTalepYoksay } from './OnTalepler.tsx';
import { useEskiTalepler } from './eski-talepler.ts';
import { ILK_SAYFA, TalepListesi, type Durum, type TalepKaynagi } from './TalepListesi.tsx';
import { TalepSayfasi } from './TalepSayfasi.tsx';
import { useSilinenTalepler } from './silinen-talep.ts';
import { useTalepFormu } from './TalepFormu.tsx';
import { HEPSI, SURE, anahtarlar, cagri } from './ortak.ts';
import './talep.css';

// 4414 (kullanıcı yazısı 12.12): Taleplerim ayrı sayfa değildir; Satın Alma'nın Talepler maddesi herkesin tek sayfasıdır. Ön talepler ve
// bütün talepler tek tabloda (TalepListesi); yeni talep ve düzenleme form penceresinde açılır.
// Talebe basınca talebin sayfası listenin yerine gelir ("Taleplere dön" ile geri). 4763: Logo'dan gelip eksiği yüzünden talep olmamış belge
// aynı listededir; sayfası ?logo=<Logo kayıt no> adresindedir.
export function TaleplerimSayfasi() {
  const [secili, seciliYaz] = useState<string | null>(null);
  // 4665: Onaylar'dan, bildirimden ya da e-postadan gelinen talep sayfası kararla ya da geri tuşuyla Onaylar'a döner.
  // Adresteki e-posta eylemi (?eylem=) yalnız sayfayı açar; karar sayfadaki bantta verilir (Risk 1).
  const [donus, donusYaz] = useState<'onaylar' | null>(null);
  const form = useTalepFormu();
  const [adres, adresYaz] = useSearchParams();
  const git = useNavigate();
  useEffect(() => {
    const talep = adres.get('talep');
    if (talep === null) return;
    seciliYaz(talep);
    donusYaz(adres.get('donus') === 'onaylar' ? 'onaylar' : null);
    adresYaz((eski) => {
      const y = new URLSearchParams(eski);
      for (const a of ['talep', 'bolum', 'donus', 'eylem']) y.delete(a);
      return y;
    }, { replace: true });
  }, [adres, adresYaz]);
  const talepler = useQuery({
    queryKey: [...anahtarlar.taleplerim(HEPSI), 'hepsi'],
    queryFn: () => cagri.get('/satin-alma-taleplerim', { sorgu: { sinir: HEPSI, kapsam: 'hepsi' }, ...SURE }),
  });
  const islemler = useOturum().data?.islemler ?? [];
  const talepAcar = islemler.includes('satin-alma.talep-ac');
  // 4541 a: ön talebi yalnız ön talep yetkisi olan görür ve çevirir (sunucu da aynı kuralla boş döner); çevirmek talep açmaktır.
  const onTalepGorur = talepAcar && islemler.includes('satin-alma.on-talep');
  const onTalepler = useQuery({ queryKey: anahtarlar.onTalepler, queryFn: () => cagri.get('/satin-alma-on-talepleri', SURE), enabled: onTalepGorur });
  const yoksay = useOnTalepYoksay();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const yazar = islemler.includes('satin-alma.yaz');
  const okur = islemler.some((i) => i === 'satin-alma.oku' || i === 'satin-alma.yaz' || i === 'satin-alma.onayla');
  const bekleyenler = useLogoBekleyenleri('satin-alma-talebi', okur);
  // Durum süzgeci burada durur: eksiği tamamlamak için belgeye gidip dönen kişi aynı süzgeçte kalır.
  const [durum, durumYaz] = useState<Durum>(() => (adres.get('durum') === 'talep-onayi' ? 'talep-onayi' : 'acik'));
  const [sayfaYeri, sayfaYeriYaz] = useState(ILK_SAYFA);
  const birlestir = (l: readonly { id: string }[]) => {
    void cagri.post('/satin-alma-talepleri/birlestir', { govde: { id: yeniIstekKimligi(), talepIdleri: l.map((t) => t.id) }, ...SURE })
      .then((c) => { bildir('tamam', `${c.no} birleşik talebi açıldı.`); void istemci.invalidateQueries({ queryKey: anahtarlar.taleplerim(HEPSI) }); })
      .catch((h: unknown) => bildir('hata', h instanceof Error && h.message ? h.message : 'Birleştirilemedi.'));
  };
  // 4515: Logo durumu ve yenile tek kutu; yenile listeyi ve Logo satırlarını tazeler, yazanda Logo turunu da ister.
  const listeyiTazele = useCallback(() => {
    void istemci.invalidateQueries({ queryKey: anahtarlar.taleplerim(HEPSI) });
    void istemci.invalidateQueries({ queryKey: ['logo', 'ayna', 'satin-alma-talebi'] });
  }, [istemci]);
  const talepleriTazele = useCallback(() => istemci.invalidateQueries({ queryKey: anahtarlar.taleplerimHepsi }), [istemci]);
  useLogoDegisinceYenile(bekleyenler.data === undefined ? undefined
    : JSON.stringify([bekleyenler.data.belgeler.map((b) => b.logoKayitNo), bekleyenler.data.eksikler]), talepleriTazele);
  const silinenler = useSilinenTalepler(talepleriTazele);
  const okunan = talepler.data?.talepler;
  const eski = useEskiTalepler(talepler.data);
  const eskiler = eski.talepler;
  const liste = useMemo(() => [...okunan ?? [], ...eskiler].filter((t) => !silinenler.has(t.id)), [okunan, eskiler, silinenler]);
  // 4419 S3: Logo senkronu şeridindeki "son alınanlar" bağlantısı (?talepNo=) o talebi adresle açar (satın almada merkezin ayrıntısı).
  // Talepler yüklenince bulunur; bilinmeyen numara adresi değiştirmez.
  const istenenNo = adres.get('talepNo');
  const hedefTalep = istenenNo === null ? undefined : liste.find((t) => t.no === istenenNo)?.id;
  useEffect(() => {
    if (hedefTalep !== undefined) adresYaz({ talep: hedefTalep }, { replace: true });
  }, [hedefTalep, adresYaz]);
  const talebeGit = useCallback((id: string) => { adresYaz({ talep: id }, { replace: true }); }, [adresYaz]);
  const acik = secili === null ? null : liste.find((t) => t.id === secili) ?? null;
  // Bağlantısıyla gelinen talep silinmiş ya da listenin sınırından eski olabilir; sessizce listede kalınmaz.
  const bulunamadi = secili !== null && acik === null && talepler.isSuccess && !talepler.isFetching && eski.hal !== 'okunuyor' && !silinenler.has(secili);
  useEffect(() => {
    if (!bulunamadi) return;
    seciliYaz(null);
    bildir('hata', 'Talep listede bulunamadı; silinmiş ya da eski olabilir.');
  }, [bulunamadi, bildir]);
  if (acik) {
    return (
      <div className="sa-talep">
        <TalepSayfasi key={acik.id} t={acik} duzenle={form.duzenle} geriEtiketi={donus === 'onaylar' ? 'Onaylara dön' : 'Taleplere dön'}
          geri={() => { seciliYaz(null); if (donus === 'onaylar') void git('/satin-alma/onaylar'); }} />
        {form.pencere}
      </div>
    );
  }
  const kaynaklar: EkranKaynagi<TalepKaynagi>[] = [
    { anahtar: 'talep', ad: 'Talepler', sorgu: talepler },
    ...(onTalepGorur ? [{ anahtar: 'on' as const, ad: 'Ön talepler', sorgu: onTalepler }] : []),
    ...(okur ? [{ anahtar: 'logo' as const, ad: "Logo'dan eksik gelen talepler", sorgu: bekleyenler }] : []),
  ];
  // Talepler alınamadı ve gösterecek başka satır da yoksa boş tablo ile süzgeçler çizilmez; nedeni bantta yazar.
  const gosterilecekYok = alinamayanKaynaklar(kaynaklar).some((k) => k.anahtar === 'talep')
    && (onTalepler.data?.onTalepler ?? []).length === 0 && (onTalepler.data?.musteridenBeklenenler ?? []).length === 0 && (bekleyenler.data?.belgeler ?? []).length === 0;
  const logoKayitNo = Number(adres.get('logo') ?? '');
  if (okur && Number.isSafeInteger(logoKayitNo) && logoKayitNo > 0) {
    return (
      <div className="sa-talep">
        <LogoTalepBelgesi key={logoKayitNo} logoKayitNo={logoKayitNo} talepler={liste} okunuyor={talepler.isFetching} tazele={listeyiTazele}
          talebeGit={talebeGit} listeye={() => { adresYaz((eski) => { const y = new URLSearchParams(eski); y.delete('logo'); return y; }); }} />
      </div>
    );
  }
  return (
    <div className="sa-talep">
      <SayfaBasligi baslik="Talepler" simge="list"
        {...(talepAcar ? { birincil: { etiket: 'Yeni talep', simge: 'plus' as const, yap: () => form.yeni() } } : {})}
        {...(okur ? {
          ek: <LogoSenkronDugmesi tur="satin-alma-talebi" turIster={yazar} tazeleniyor={talepler.isFetching} yenilendi={listeyiTazele} tabloda={() => { durumYaz('logo-eksik'); }} />,
        } : {})} />
      <EksikKaynaklar kaynaklar={kaynaklar} {...(gosterilecekYok ? {} : { etkisi: 'Liste eksiktir.' })} />
      {gosterilecekYok ? null : <TalepListesi talepler={liste} eski={eski} onTalepler={onTalepGorur ? (onTalepler.data?.onTalepler ?? []) : []} musteriden={onTalepGorur ? onTalepler.data?.musteridenBeklenenler ?? [] : []} yukleniyor={talepler.isPending} gelmeyen={gelmeyenKaynaklar(kaynaklar)}
        durum={durum} durumYaz={durumYaz} yer={[sayfaYeri, sayfaYeriYaz]}
        logo={bekleyenler.data ? { veri: bekleyenler.data, belgeAc: (b) => { adresYaz((eski) => { const y = new URLSearchParams(eski); y.set('logo', String(b.logoKayitNo)); return y; }); }, tazele: listeyiTazele } : null}
        sec={(t) => seciliYaz(t.id)} cevir={onTalepGorur ? (l) => form.yeni(l) : null} yoksay={onTalepGorur ? yoksay.ac : null} birlestir={yazar ? birlestir : null} />}
      {form.pencere}
      {yoksay.pencere}
    </div>
  );
}
