// Artwork for the planned iPhone draw and for tickets or periods that name it.
export function giftPrizeImage(
  prize: string | null | undefined
): number | undefined {
  return /iphone\s*18\b/i.test(prize || '')
    ? require('../../../assets/iphone-18-pro-01_5-1.webp')
    : undefined;
}
