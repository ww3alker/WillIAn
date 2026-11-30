import { tratarRequisicao } from "../Server.js";

export default function handler(req, res) {
  return tratarRequisicao(req, res);
}
