const zookeeperService = require('./dist/services/zookeeper-client.service.js');
console.log('Zookeeper:', zookeeperService.ZookeeperClientService);

const shortenService = require('./dist/services/shorten.service.js');
console.log('Shorten:', shortenService.ShortenService);
