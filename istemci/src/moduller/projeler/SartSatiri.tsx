import { useId, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { KapiSarti, SartKomutuCevabi } from '#paylasilan/sozlesme/projeler-apqp.ts';
import { CokSatir, Dugme, Pencere, Rozet } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';
import { SART_METNI, SART_TONU, sartGorunumu } from './apqp-gorunum.ts';
import { gunFarki, tarihMetni } from './gosterim.ts';
import { useIstekKimligi } from './komut.ts';

export interface SartHedefi { projeId: number; faz: number; sira: number; metin: string }

// 4025 A2: kapatma ve geri açma APQP kaydını ve Görevlerim'deki şart listesini tazeler (sorumlu projeyi okuyamıyor olabilir).
function useSartKomutu(h: SartHedefi, eylem: 'kapat' | 'geri-ac', bitti: () => void) {
  const istemci = useQueryClient();
  const kimlik = useIstekKimligi();
  return useMutation({
    mutationFn: (govde: unknown) => api.post<SartKomutuCevabi>(
      `/projeler/${String(h.projeId)}/apqp/kapilar/${String(h.faz)}/sartlar/${String(h.sira)}/${eylem}`, govde, { istekKimligi: kimlik.al() },
    ),
    onSuccess: async () => {
      await istemci.invalidateQueries({ queryKey: anahtarlar.apqp(h.projeId) });
      await istemci.invalidateQueries({ queryKey: anahtarlar.gorevlerim });
      bitti();
    },
    onError: kimlik.hataSonrasi,
  });
}

// Kapatmada açıklama isteğe bağlı, geri açmada gerekçe zorunlu (sunucuda da).
export function SartPenceresi({ hedef, eylem, kapat }: { hedef: SartHedefi; eylem: 'kapat' | 'geri-ac'; kapat: () => void }) {
  const kimlik = useId();
  const [metin, metinYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const komut = useSartKomutu(hedef, eylem, kapat);
  const geriAc = eylem === 'geri-ac';
  const ilet = (o: FormEvent) => {
    o.preventDefault();
    const m = metin.trim();
    if (geriAc && m === '') { hataYaz('Gerekçe yazın.'); return; }
    komut.mutate(geriAc ? { gerekce: m } : { aciklama: m === '' ? null : m });
  };
  return (
    <Pencere
      acik kapat={kapat} baslik={geriAc ? 'Şartı geri aç' : 'Şartı kapat'}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.isPending}>Vazgeç</Dugme>
          <Dugme tur={geriAc ? 'tehlike' : 'birincil'} type="submit" form={kimlik} yukleniyor={komut.isPending}>{geriAc ? 'Geri aç' : 'Şartı kapat'}</Dugme>
        </>
      )}
    >
      <form id={kimlik} className="tc-form" onSubmit={ilet} noValidate>
        <p className="tc-form-tam"><strong>{`Kapı ${String(hedef.faz)}`}</strong>{` · ${hedef.metin}`}</p>
        <div className="tc-form-tam">
          <CokSatir etiket={geriAc ? 'Gerekçe' : 'Açıklama'} required={geriAc} value={metin} maxLength={500} hata={hata ?? undefined}
            ipucu={geriAc ? 'Şart yeniden açık olur; önceki kapanış geçmişte kalır.' : 'İsteğe bağlı: ne yapıldı, kanıt nerede.'}
            onChange={(e) => { metinYaz(e.target.value); hataYaz(null); }} />
        </div>
        {komut.isError && <p className="tc-form-tam tc-prj-hata" role="alert">{hataIletisi(komut.error, geriAc ? 'Şart geri açılamadı' : 'Şart kapatılamadı')}</p>}
      </form>
    </Pencere>
  );
}

export function SartRozeti({ s, bugun }: { s: Pick<KapiSarti, 'durum' | 'sonGun'>; bugun: string }) {
  const g = sartGorunumu(s, bugun);
  const gun = g === 'gecikti' ? gunFarki(s.sonGun, bugun) : null;
  return <Rozet ton={SART_TONU[g]}>{gun === null ? SART_METNI[g] : `${SART_METNI[g]} · ${String(gun)}\u00a0g`}</Rozet>;
}

// Kapı geçmişinde bir şart: durum rozeti, sorumlu ve son gün; kapanmışsa kapatan ve tarih. Geçerli kapıda sorumlu ya da kapı yetkilisi
// kapatır ve geri açar; yeniden açılmış kapının şartı yalnız iz olarak durur.
export function SartSatiri({ s, hedef, bugun, gecerli, yetkili }: {
  s: KapiSarti; hedef: SartHedefi; bugun: string; gecerli: boolean; yetkili: boolean;
}) {
  const [pencere, pencereYaz] = useState<'kapat' | 'geri-ac' | null>(null);
  return (
    <span className="tc-prj-apqp-sart-satir">
      {gecerli ? <SartRozeti s={s} bugun={bugun} /> : <Rozet ton="pasif">{SART_METNI[s.durum === 'tamam' ? 'tamam' : 'acik']}</Rozet>}
      <span>{s.metin}</span>
      <span className="tc-prj-soluk">{`${s.sorumluAd ?? '—'} · son gün ${tarihMetni(s.sonGun)}`}</span>
      {s.durum === 'tamam' && (
        <span className="tc-prj-soluk">{`Kapatan ${s.kapatanAd ?? '—'} · ${s.kapanisAn === null ? '—' : tarihSaatMetni(s.kapanisAn)}${s.kapanisAciklama === null ? '' : ` · ${s.kapanisAciklama}`}`}</span>
      )}
      {gecerli && yetkili && (s.durum === 'acik'
        ? <Dugme simge="check" aria-label={`Şartı kapat: ${s.metin}`} onClick={() => { pencereYaz('kapat'); }}>Kapat</Dugme>
        : <Dugme simge="rotate" aria-label={`Şartı geri aç: ${s.metin}`} onClick={() => { pencereYaz('geri-ac'); }}>Geri aç</Dugme>)}
      {pencere !== null && <SartPenceresi hedef={hedef} eylem={pencere} kapat={() => { pencereYaz(null); }} />}
    </span>
  );
}
