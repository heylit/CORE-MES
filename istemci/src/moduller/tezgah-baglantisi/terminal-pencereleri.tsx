import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { DurusNedeni } from '#paylasilan/sozlesme/durus-nedenleri.ts';
import type { TerminalKomutCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { Dugme, Girdi, Pencere, Secim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { adetMetni } from './deneme-ortak.tsx';

// Örnek makine terminalinin kayıt pencereleri (kart 4289): her biri Üretim Terminali'nin kullandığı üretim emri komutuna giden
// tezgâh bağlantısı komutunu çağırır; kural, ret ve uyarı o komutundur.
export type TerminalKomutu = 'sayim-onayla' | 'fire' | 'durdur' | 'devam' | 'bitir' | 'yeniden-dene';

interface HurdaNedeni { id: number; kod: string; ad: string; aktif: boolean }

function useKomut(cihazAdi: string, komut: TerminalKomutu, kapat: () => void) {
  const istemci = useQueryClient();
  return useMutation({
    // Her basış yeni kimlik alır; ağ yinelemesi aynı kimliği taşır (sunucu tekrar korumalı).
    mutationFn: (govde: object) => api.post<TerminalKomutCevabi>(`/tezgah-baglantisi/terminal/${encodeURIComponent(cihazAdi)}/${komut}`, govde, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: async () => { await istemci.invalidateQueries({ queryKey: ['tezgah-baglantisi'] }); kapat(); },
    // Ret (ör. fark değişti) sayıları tazeler: pencere ve düğme etiketi yeni farkı gösterir (Arayüz b2).
    onError: () => istemci.invalidateQueries({ queryKey: ['tezgah-baglantisi'] }),
  });
}

const Hata = ({ hata }: { hata: unknown }) => (hata ? <p className="tc-tzb-eski" role="alert">{hataIletisi(hata, 'Kayıt yazılamadı')}</p> : null);

export function SayimOnayPenceresi({ acik, kapat, cihazAdi, tezgah, terminal, fark }: {
  acik: boolean; kapat: () => void; cihazAdi: string; tezgah: number; terminal: number; fark: number;
}) {
  const k = useKomut(cihazAdi, 'sayim-onayla', kapat);
  return (
    <Pencere acik={acik} kapat={kapat} baslik="Sayımı onayla" alt={<>
      <Dugme onClick={kapat}>Vazgeç</Dugme>
      <Dugme tur="birincil" simge="check" yukleniyor={k.isPending} onClick={() => k.mutate({ fark })}>{`${adetMetni(fark)} sağlam yaz`}</Dugme>
    </>}>
      <dl className="tc-tzb-mt-liste">
        <dt>Tezgâh saydı</dt><dd>{adetMetni(tezgah)}</dd>
        <dt>Terminalde yazılı</dt><dd>{adetMetni(terminal)}</dd>
        <dt>Yazılacak</dt><dd><b>{adetMetni(fark)} sağlam</b></dd>
      </dl>
      <p className="tc-tzb-not">Sayım üretim emrine Üretim Terminali'ndeki gibi yazılır; yanlışsa terminalden eksi sayımla düzeltilir.</p>
      <Hata hata={k.error} />
    </Pencere>
  );
}

export function FirePenceresi({ acik, kapat, cihazAdi }: { acik: boolean; kapat: () => void; cihazAdi: string }) {
  const k = useKomut(cihazAdi, 'fire', kapat);
  const nedenler = useQuery({ queryKey: ['hurda-nedenleri'], queryFn: () => api.get<{ nedenler: HurdaNedeni[] }>('/hurda-nedenleri?yalnizAktif=true'), enabled: acik });
  const [adet, adetYaz] = useState('1');
  const [neden, nedenYaz] = useState('');
  const n = Number(adet);
  const gecerli = Number.isInteger(n) && n > 0 && neden !== '';
  return (
    <Pencere acik={acik} kapat={kapat} baslik="Fire" alt={<>
      <Dugme onClick={kapat}>Vazgeç</Dugme>
      <Dugme tur="birincil" simge="x" disabled={!gecerli} yukleniyor={k.isPending} onClick={() => k.mutate({ adet: n, hurdaNedeniId: Number(neden) })}>Fireyi yaz</Dugme>
    </>}>
      <Girdi etiket="Adet" inputMode="numeric" value={adet} onChange={(e) => adetYaz(e.target.value)} required />
      <Secim etiket="Fire nedeni" bosSecenek="Seçin" required value={neden} onChange={(e) => nedenYaz(e.target.value)}
        secenekler={(nedenler.data?.nedenler ?? []).map((x) => ({ deger: String(x.id), baslik: x.ad }))} />
      <Hata hata={k.error} />
    </Pencere>
  );
}

export function DurusPenceresi({ acik, kapat, cihazAdi }: { acik: boolean; kapat: () => void; cihazAdi: string }) {
  const k = useKomut(cihazAdi, 'durdur', kapat);
  const nedenler = useQuery({ queryKey: ['durus-nedenleri'], queryFn: () => api.get<{ nedenler: DurusNedeni[] }>('/durus-nedenleri?yalnizAktif=true'), enabled: acik });
  const [neden, nedenYaz] = useState('');
  return (
    <Pencere acik={acik} kapat={kapat} baslik="Duruş nedeni" alt={<>
      <Dugme onClick={kapat}>Vazgeç</Dugme>
      <Dugme tur="birincil" simge="pause" disabled={neden === ''} yukleniyor={k.isPending} onClick={() => k.mutate({ durusNedeniId: Number(neden) })}>İşi durdur</Dugme>
    </>}>
      <p className="tc-tzb-not">Tezgâh duruyor. Neden seçilince iş durmuş olarak yazılır; tezgâh yeniden çalışınca "Devam" ile sürer.</p>
      <Secim etiket="Duruş nedeni" bosSecenek="Seçin" required value={neden} onChange={(e) => nedenYaz(e.target.value)}
        secenekler={(nedenler.data?.nedenler ?? []).map((x) => ({ deger: String(x.id), baslik: x.ad }))} />
      <Hata hata={k.error} />
    </Pencere>
  );
}

// Devam, Bitir ve Yeniden dene (4289 D3) pencere açmaz; sonuç ya da ret bildirimle döner.
export function useDogrudanKomut(cihazAdi: string, komut: 'devam' | 'bitir' | 'yeniden-dene') {
  return useKomut(cihazAdi, komut, () => undefined);
}
