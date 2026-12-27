declare module 'lunar-javascript' {
  export const Solar: {
    fromYmd(year: number, month: number, day: number): any;
    fromYmdHms(
      year: number,
      month: number,
      day: number,
      hour: number,
      minute: number,
      second: number,
    ): any;
    fromBaZi(
      year: string,
      month: string,
      day: string,
      time: string,
      sect?: number,
      baseYear?: number,
    ): any;
  };
  export const LunarYear: {
    fromYear(year: number): { getLeapMonth(): number };
  };
  export const Lunar: {
    fromYmd(year: number, month: number, day: number): any;
    fromYmdHms(
      year: number,
      month: number,
      day: number,
      hour: number,
      minute: number,
      second: number,
    ): any;
  };
}
