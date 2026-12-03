declare module 'heic-decode' {
  export interface DecodedHeicImage {
    width: number;
    height: number;
    data: Uint8Array | Uint8ClampedArray;
  }

  export default function heicDecode(input: { buffer: Uint8Array | Buffer }): Promise<DecodedHeicImage>;
}
