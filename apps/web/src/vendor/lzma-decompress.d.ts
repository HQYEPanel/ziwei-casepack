declare const LZMA: {
  decompress: (
    data: Uint8Array | number[],
    onFinish?: (result: string | Uint8Array) => void,
  ) => string | Uint8Array;
};
export default LZMA;
