import type { PriceWindow } from "../types/research";

// Raw MS price bars from the report redesign reference data (the run's stored `_bars`).
export const msPriceBarsRaw = {
  dates: [
    "2026-10-29",
    "2026-10-30",
    "2026-11-02",
    "2026-11-03",
    "2026-11-04",
    "2026-11-05",
    "2026-11-06",
    "2026-11-09",
    "2026-11-10",
    "2026-11-11",
    "2026-11-12",
    "2026-11-13",
    "2026-11-16",
    "2026-11-17",
    "2026-11-18",
    "2026-11-19",
    "2026-11-20",
    "2026-11-23",
    "2026-11-24",
    "2026-11-25",
    "2026-11-27",
  ],
  open: [
    192.37, 185.85, 187, 186.55, 190.01, 195.995, 182.4, 185.22, 187.96, 190.26,
    189.8, 191.99, 188, 184.64, 182.68, 183.64, 173.07, 174.97, 170.6, 163.96,
    171.89,
  ],
  high: [
    193.06, 186.9872, 188.295, 186.88, 194.11, 196.9699, 185.335, 190.14,
    188.57, 191.2094, 191.72, 192.0055, 189.31, 186.49, 183.72, 184.03, 173.395,
    175.06, 174.02, 168.67, 172.412,
  ],
  low: [
    189.59, 182.19, 185.41, 183.911, 187.015, 179.91, 181.36, 184.37, 185.46,
    187.25, 189.06, 188.32, 183.45, 181.26, 180.1019, 173.99, 164.91, 171.29,
    167.4, 162.58, 169.585,
  ],
  close: [
    188.85, 184.3, 185.73, 186.09, 193.97, 182.44, 181.44, 187.1, 187.56,
    190.61, 189.17, 190.65, 185.57, 183.53, 181.17, 174.98, 165.67, 172.6,
    168.79, 167.55, 170.88,
  ],
  volume: [
    5553750, 7944039, 5215744, 5337293, 7871508, 10870834, 6019777, 8834366,
    4261300, 5272835, 4004730, 4450383, 5680765, 4352967, 5175822, 8261724,
    10501911, 8080498, 9313540, 9744579, 3411747,
  ],
  adjustment: "split_and_dividend_adjusted",
  spy: [
    769.36, 755.72, 752.1, 754.35, 766.81, 733, 735.29, 752.69, 749.92, 759.81,
    757.12, 754.37, 739.95, 732.44, 730.2, 715.87, 689.81, 722.29, 718.78,
    716.7, 728.32,
  ],
  sector: [
    56.94, 56.51, 57.56, 57.19, 59.2, 57.5, 57.16, 57.99, 58.29, 58.63, 58.21,
    58.68, 58.18, 57.07, 56.42, 55.58, 54.57, 55.65, 56.11, 56.51, 57.16,
  ],
  sectorSymbol: "XLF",
} as const;

/** The MS run's window as `GET /research-runs/{id}/price-window` returns it. */
export const priceWindowFixture: PriceWindow = {
  run_id: "0f2777d1-0640-4724-85b7-cd15d1a60d45",
  symbol: "MS",
  adjustment_state: msPriceBarsRaw.adjustment,
  sessions: msPriceBarsRaw.dates.map((date, i) => ({
    date,
    close: msPriceBarsRaw.close[i],
    volume: msPriceBarsRaw.volume[i],
  })),
  market: { symbol: "SPY", closes: [...msPriceBarsRaw.spy] },
  sector: {
    symbol: msPriceBarsRaw.sectorSymbol,
    closes: [...msPriceBarsRaw.sector],
  },
  price_quality: "fresh",
  volume_quality: "fresh",
  market_status: "available",
  sector_status: "available",
  sector_symbol: msPriceBarsRaw.sectorSymbol,
};

// Raw MSFT price bars from the same reference data (the MSFT run's stored `_bars`, OHLC other than close omitted).
export const msftPriceBarsRaw = {
  dates: [
    "2026-10-29",
    "2026-10-30",
    "2026-11-02",
    "2026-11-03",
    "2026-11-04",
    "2026-11-05",
    "2026-11-06",
    "2026-11-09",
    "2026-11-10",
    "2026-11-11",
    "2026-11-12",
    "2026-11-13",
    "2026-11-16",
    "2026-11-17",
    "2026-11-18",
    "2026-11-19",
    "2026-11-20",
    "2026-11-23",
    "2026-11-24",
    "2026-11-25",
    "2026-11-27",
  ],
  close: [
    529.12, 520.9, 506.14, 519.99, 554.73, 534.9, 529.59, 544.13, 532.13,
    520.12, 521.99, 522.87, 516.99, 505.26, 507.31, 498.3, 484.52, 492.5,
    496.13, 489.93, 492.85,
  ],
  volume: [
    39420309, 38462029, 34861299, 20088758, 50910838, 42607614, 27051973,
    25434115, 27022781, 29165571, 18725830, 26272975, 30311955, 28082621,
    22131327, 29430809, 47322643, 30501098, 23180494, 26842609, 12563011,
  ],
  adjustment: "split_and_dividend_adjusted",
  spy: [
    769.36, 755.72, 752.1, 754.35, 766.81, 733, 735.29, 752.69, 749.92, 759.81,
    757.12, 754.37, 739.95, 732.44, 730.2, 715.87, 689.81, 722.29, 718.78,
    716.7, 728.32,
  ],
  sector: [
    188.74, 179.51, 174.22, 176.51, 176.5, 162.38, 164.74, 170.88, 168.91,
    174.36, 173.77, 170.28, 164.76, 163.26, 163.81, 160.69, 149.01, 162.38,
    157.09, 155.79, 160.15,
  ],
  sectorSymbol: "XLK",
} as const;

/** The MSFT run's window as the endpoint returns it. */
export const msftPriceWindowFixture: PriceWindow = {
  run_id: "3b9e6fb1-4ef2-4904-9f1e-96ce25a68d58",
  symbol: "MSFT",
  adjustment_state: msftPriceBarsRaw.adjustment,
  sessions: msftPriceBarsRaw.dates.map((date, i) => ({
    date,
    close: msftPriceBarsRaw.close[i],
    volume: msftPriceBarsRaw.volume[i],
  })),
  market: { symbol: "SPY", closes: [...msftPriceBarsRaw.spy] },
  sector: {
    symbol: msftPriceBarsRaw.sectorSymbol,
    closes: [...msftPriceBarsRaw.sector],
  },
  price_quality: "fresh",
  volume_quality: "fresh",
  market_status: "available",
  sector_status: "available",
  sector_symbol: msftPriceBarsRaw.sectorSymbol,
};
