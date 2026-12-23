/** La ruta de la api de un negocio: `/businesses/:businessId` y lo que siga. */
export const businessPath = (businessId: string, suffix = '') =>
  `/businesses/${encodeURIComponent(businessId)}${suffix}`;
