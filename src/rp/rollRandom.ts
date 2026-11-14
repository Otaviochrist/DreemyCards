/** API do RP preservada; o contexto compartilhado permite replay no wrapper transacional. */
export {
    sequenceRandom as actionRandom,
    withRandomSample as withActionRoll,
    currentRandomSample as currentActionSample,
} from "../functions/randomSequence";
