import { createGateway } from './gateway.mjs';

createGateway(process.env).listen(Number(process.env.PORT || 3000), '0.0.0.0');
