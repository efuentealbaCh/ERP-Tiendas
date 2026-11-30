import dns from 'node:dns';

// Docker Desktop en Windows puede colgarse con `localhost` resuelto a `::1`.
dns.setDefaultResultOrder('ipv4first');
