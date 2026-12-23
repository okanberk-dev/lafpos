import type { OpenCheckDTO } from '@shared/types';

/** Gün sonunu gerçekten tutan satışlar: mağazanın boş satışını sunucu gün kapanırken kendisi kapatır */
export const gunSonunuTutan = (orders: OpenCheckDTO[]): OpenCheckDTO[] => orders.filter((o) => !o.kendiKapanir);
