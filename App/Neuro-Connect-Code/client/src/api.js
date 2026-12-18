import axios from "axios";
export const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL || "").replace(
  /\/$/,
  "",
);
export const SOCKET_ORIGIN =
  import.meta.env.VITE_SOCKET_URL || API_ORIGIN || window.location.origin;
axios.defaults.baseURL = API_ORIGIN;
axios.defaults.withCredentials = true;
axios.defaults.headers.common["X-Requested-With"] = "XMLHttpRequest";
axios.defaults.timeout = 45000;
export default axios;
