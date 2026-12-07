/** Short contact gaps are treated as one episode; physical contact and duration remain unchanged. */
export const CONTACT_EPISODE_GAP_MS = 250;

/** Keep only the latest end time per bounded contact key. */
export class ContactEpisodes {
    constructor() {
        this.ends = new Map();
    }

    startsEpisode(key, now) {
        const end = this.ends.get(key);
        return end === undefined || now - end >= CONTACT_EPISODE_GAP_MS;
    }

    end(key, now) {
        this.ends.set(key, now);
    }
}
