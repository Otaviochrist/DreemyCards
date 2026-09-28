import NodeCache from 'node-cache';

export default class CacheManager {
    private cache: NodeCache;

    constructor() {
        this.cache = new NodeCache();
    }

    public async syncData2Cache(data: any, ttl: number) {
        this.cache.set(data.id, data, ttl);
    }

    public async findCardByID(cardID: string) {
        return this.cache.get(`card_${cardID}`);
    };

    public async setCard(cardID: string, card: any, ttl: number) {
        this.cache.set(`card_${cardID}`, card, ttl);
    };

    public async findValueByUserID(id: string): Promise<any | undefined> {
        const data = this.cache.get(id);
        return data;
    }
}
