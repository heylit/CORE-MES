import { expect, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { YururlukTuru, YururlukUyarisi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '../veri/api.ts';

const SORU = { name: 'Bu revizyon değişiklik emrinde yok' };
interface Yazma { govde: Record<string, unknown>; kimlik: string | null }

// Ekran testinin sahte sunucusunun önüne geçer: adı verilen komutu onay işareti gelene kadar sunucunun 409'uyla çevirir, ötekiler geçer.
function uyariKur(yolSonu: string, tur: YururlukTuru): Yazma[] {
  const yazmalar: Yazma[] = [];
  const sunucu = globalThis.fetch;
  const ayrinti: YururlukUyarisi = { neden: 'emirsiz-yururluk', kip: 'uyar', tur, malzemeler: [{ malzemeId: 7, kod: 'ORN-7', ad: null }], musteriOnayi: [] };
  vi.stubGlobal('fetch', vi.fn((adres: string, secenek?: RequestInit) => {
    if (secenek?.method !== 'POST' || !adres.endsWith(yolSonu)) return sunucu(adres, secenek);
    const govde = JSON.parse(String(secenek.body)) as Record<string, unknown>;
    yazmalar.push({ govde, kimlik: new Headers(secenek.headers).get(ISTEK_KIMLIGI_BASLIGI) });
    return govde['emirsizOnay'] === true ? sunucu(adres, secenek)
      : Promise.resolve(new Response(JSON.stringify({ kod: 'ONAY_GEREKLI', mesaj: 'Değişiklik emrinde yok.', ayrinti }), { status: 409 }));
  }));
  return yazmalar;
}
const sorudaBas = async (ad: string): Promise<void> => {
  fireEvent.click(within(await screen.findByRole('dialog', SORU)).getByRole('button', { name: ad }));
  await waitFor(() => { expect(screen.queryByRole('dialog', SORU)).toBeNull(); });
};

// 4952: ekran emirsiz yürürlük uyarısını sorar. Vazgeçilince başka istek gitmez ve başarı yazılmaz; sürdürülünce aynı komut onay işareti
// ve yeni kimlikle yinelenir. kimliksiz: ucu tekrar korumalı değildir, istek kimliği taşımaz.
export async function emirsizSoruyuDene(g: { yolSonu: string; tur: YururlukTuru; gonder: () => Promise<void>; basari: () => unknown; kimliksiz?: boolean }): Promise<void> {
  const yazmalar = uyariKur(g.yolSonu, g.tur);
  await g.gonder();
  await screen.findByRole('dialog', SORU);
  // Komutun kendi onay penceresi soru açılınca kapanır; üst üste iki soru kalmaz.
  expect(screen.queryAllByRole('dialog', { hidden: true, name: / onayla$|yayınlansın mı/i })).toEqual([]);
  await sorudaBas('Vazgeç');
  expect(yazmalar).toHaveLength(1);
  expect(yazmalar[0]!.govde).not.toHaveProperty('emirsizOnay');
  expect(g.basari()).toBeFalsy();
  yazmalar.length = 0;
  await g.gonder();
  await sorudaBas('Yürürlüğe al');
  await waitFor(() => { expect(g.basari()).toBeTruthy(); });
  expect(yazmalar).toHaveLength(2);
  expect(yazmalar[1]!.govde).toEqual({ ...yazmalar[0]!.govde, emirsizOnay: true });
  if (g.kimliksiz === true) return;
  expect(yazmalar[1]!.kimlik).toBeTruthy();
  expect(yazmalar[1]!.kimlik).not.toBe(yazmalar[0]!.kimlik);
}
