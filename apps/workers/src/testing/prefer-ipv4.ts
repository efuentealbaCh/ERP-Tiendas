import dns from 'node:dns';

// Docker Desktop en Windows puede quedarse colgado por IPv6 (`::1`).
dns.setDefaultResultOrder('ipv4first');
