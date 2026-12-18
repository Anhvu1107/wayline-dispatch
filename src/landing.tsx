import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  ArrowRight,
  Route as Brand,
  Shuffle,
  MapPin,
  Timer,
  Download,
} from "lucide-react";
import "@fontsource-variable/manrope";
import "./landing.css";
import { places, solve, length } from "./domain";

const params = new URLSearchParams(location.search);
const vi = params.has("lang")
  ? params.get("lang") === "vi"
  : document.referrer.split("?")[0].endsWith("/vi.html") ||
    navigator.language.startsWith("vi");
const t = (en: string, vn: string) => (vi ? vn : en);
document.documentElement.lang = t("en", "vi");
const source = "https://github.com/Anhvu1107/wayline-dispatch";
const guide = source + "#run-locally";
const publicPage = import.meta.env.MODE === "overview";
const enter = publicPage ? guide : "./app.html";
const flip = () => {
  const url = new URL(location.href);
  url.searchParams.set("lang", vi ? "en" : "vi");
  location.assign(url);
};
const product = "Wayline";
const openText = t("Plan a route", "Lập tuyến đường");
function Action() {
  return (
    <a className="action" data-open href={enter}>
      {publicPage ? t("Run locally", "Hướng dẫn chạy") : openText}
      <ArrowRight size={19} />
    </a>
  );
}
const mark = (
  <a href="#start" className="wordmark">
    <Brand size={28} strokeWidth={2.25} />
    {product}
  </a>
);
function Header() {
  return (
    <header id="start">
      <nav className="wrap" aria-label={t("Main", "Điều hướng")}>
        {mark}
        <div className="links">
          <a href="#features">{t("Dispatch tools", "Công cụ")}</a>
          <button
            className="lang"
            onClick={flip}
            aria-label={t("Tiếng Việt", "English")}
          >
            {t("VI", "EN")}
          </button>
          <a className="sign" href={publicPage ? source : enter}>
            {publicPage ? t("Source", "Mã nguồn") : t("Sign in", "Đăng nhập")}
            <ArrowUpRight size={16} />
          </a>
        </div>
      </nav>
    </header>
  );
}
function Foot() {
  return (
    <footer className="wrap">
      {mark}
      <span>
        {t("Interactive preview · Sample data", "Xem thử · Dữ liệu mẫu")}
      </span>
      <a href={source}>
        GitHub <ArrowUpRight size={15} />
      </a>
    </footer>
  );
}
const start = [2, 1, 3, 4, 5, 7, 6, 8],
  optimal = solve(start);
function Landing() {
  const [fast, toggle] = useState(true);
  const order = fast ? optimal : start;
  const path = [0, ...order, 0]
    .map((i) => [places[i].x, places[i].y].join(","))
    .join(" ");
  return (
    <>
      <Header />
      <main>
        <section className="trip">
          <div className="wrap">
            <div className="brief">
              <div className="kicker">
                01 / {t("Last-mile dispatch", "Điều phối giao hàng")}
              </div>
              <h1>
                {t("Every stop.", "Đủ điểm giao.")}
                <br />
                <i>{t("Fewer miles.", "Ít đường vòng.")}</i>
              </h1>
              <p>
                {t(
                  "Arrange up to nine deliveries in the shortest round trip. See how far the driver travels and when they’ll get back.",
                  "Xếp tối đa chín điểm giao theo đường đi ngắn nhất. Xem tổng quãng đường và giờ tài xế về kho.",
                )}
              </p>
              <Action />
            </div>
            <figure>
              <svg
                viewBox="0 0 760 530"
                role="img"
                aria-label={t(
                  "Sample route from North terminal",
                  "Tuyến mẫu từ kho phía bắc",
                )}
              >
                <defs>
                  <pattern
                    id="town"
                    width="94"
                    height="68"
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(-22)"
                  >
                    <rect width="94" height="68" fill="#f5f1e6" />
                    <path
                      d="M0 0H94V68H0Z M39 0V68 M0 34H94"
                      stroke="#fff"
                      strokeWidth="7"
                      fill="none"
                    />
                    <path
                      d="M7 8h22v17H7z M47 7h38v18H47z M49 43h21v15H49z"
                      fill="#e7e2d4"
                    />
                  </pattern>
                </defs>
                <rect width="760" height="530" fill="url(#town)" />
                <path
                  fill="#c3d9b7"
                  d="M0 17L118 0 182 64 79 142 0 92ZM559 475L624 385 760 372V530H615ZM309 280l89-34 27 75-97 35z"
                />
                <path
                  d="M740 -30C675 150 300 53 438 272S260 451 216 560"
                  fill="none"
                  stroke="#afdbe0"
                  strokeWidth="41"
                />
                <path
                  d="M-20 375L780 57M316 -15L557 556M-10 230L794 335M193 -15L51 544"
                  stroke="white"
                  strokeWidth="12"
                  fill="none"
                />
                <g fill="#788477" fontSize="13" letterSpacing="3">
                  <text x="51" y="60">
                    PINE PARK
                  </text>
                  <text x="290" y="304">
                    CENTRAL
                  </text>
                  <text x="592" y="457">
                    LAKESIDE
                  </text>
                </g>
                <polyline
                  points={path}
                  stroke="white"
                  strokeWidth="13"
                  fill="none"
                  strokeLinejoin="round"
                />
                <polyline
                  points={path}
                  stroke={fast ? "#165846" : "#a06952"}
                  strokeWidth="6"
                  fill="none"
                  strokeLinejoin="round"
                  strokeDasharray={fast ? "" : "13 7"}
                />
                {order.map((id, i) => (
                  <g
                    key={id}
                    transform={
                      "translate(" + places[id].x + " " + places[id].y + ")"
                    }
                  >
                    <circle
                      r="19"
                      fill="#ff773d"
                      stroke="#fff"
                      strokeWidth="4"
                    />
                    <text
                      textAnchor="middle"
                      y="6"
                      fontWeight="850"
                      fontSize="17"
                    >
                      {i + 1}
                    </text>
                  </g>
                ))}
                <g transform="translate(116 281)">
                  <circle
                    r="16"
                    fill="#123e33"
                    stroke="white"
                    strokeWidth="5"
                  />
                  <rect
                    x="-84"
                    y="-63"
                    width="168"
                    height="34"
                    rx="7"
                    fill="#153e32"
                  />
                  <text
                    textAnchor="middle"
                    y="-41"
                    fill="white"
                    fontWeight="700"
                  >
                    North terminal
                  </text>
                </g>
              </svg>
              <figcaption>
                <div>
                  <small>
                    {fast ? t("Optimized", "Tối ưu") : t("Original", "Ban đầu")}
                  </small>
                  <b data-result aria-live="polite">
                    {length(order).toFixed(2)} km
                  </b>
                </div>
                <button data-try onClick={() => toggle(!fast)}>
                  <Shuffle size={17} />
                  {fast
                    ? t("Show original", "Xem tuyến gốc")
                    : t("Optimize", "Tối ưu")}
                </button>
              </figcaption>
            </figure>
          </div>
        </section>
        <section id="features" className="wrap guide">
          <div>
            <MapPin />
            {t("Choose stops", "Chọn điểm")}
            <p>
              {t(
                "Pick locations on the map and reorder the route by hand.",
                "Chọn điểm trên bản đồ và tự đổi thứ tự giao.",
              )}
            </p>
          </div>
          <div>
            <Timer />
            {t("Check arrival times", "Xem giờ đến")}
            <p>
              {t(
                "Preview each leg with a five-minute stop and a fixed travel speed.",
                "Ước tính từng chặng với tốc độ cố định và năm phút mỗi điểm.",
              )}
            </p>
          </div>
          <div>
            <Download />
            {t("Save the run", "Lưu lộ trình")}
            <p>
              {t(
                "Reopen saved trips and export a CSV itinerary.",
                "Mở lại chuyến đã lưu và xuất lịch trình CSV.",
              )}
            </p>
          </div>
        </section>
      </main>
      <Foot />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Landing />);
