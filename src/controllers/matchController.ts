import DreemyClient from "../client";

function normalizeSkills(habilidadeValue1: number, habilidadeValue2: number): { normalized1: number, normalized2: number } {const sum = habilidadeValue1 + habilidadeValue2; const factor = 100 / sum; const normalized1 = habilidadeValue1 * factor; const normalized2 = habilidadeValue2 * factor; return {normalized1,normalized2}};
function getOppositeSkillPercentage(oppositeSkillValue: number): number {if (oppositeSkillValue >= 60) {return 0.2;} else if (oppositeSkillValue >= 40) {return 0.15;} else if (oppositeSkillValue >= 30) {return 0.1;} else if (oppositeSkillValue >= 20) {return 0.05;} else {return 0;}};
function calculatePredominantSkillChance(habilidadeValue1: number, habilidadeValue2: number): { chancesTime1: number, chancesTime2: number } {
    const sum = habilidadeValue1 + habilidadeValue2;
    const factor = 10000 / sum;
  
    const normalized1 = Math.round(habilidadeValue1 * factor);
    const normalized2 = Math.round(habilidadeValue2 * factor);
  
    const predominantSkillValue = Math.max(normalized1, normalized2);
    const oppositeSkillValue = Math.abs(normalized1 - normalized2);
  
    let chancesTime1 = 50;
    let chancesTime2 = 50;
  
    if (normalized1 === predominantSkillValue) {
      chancesTime1 += Math.round(5 * getOppositeSkillPercentage(oppositeSkillValue));
      chancesTime2 = 100 - chancesTime1;
    } else if (normalized2 === predominantSkillValue) {
      chancesTime2 += Math.round(5 * getOppositeSkillPercentage(oppositeSkillValue));
      chancesTime1 = 100 - chancesTime2;
    }
  
    return {
      "chancesTime1": chancesTime1,
      "chancesTime2": chancesTime2,
    };
  };

  export function randomizePlayerVictory(jogadores: Array<string>, chances: Array<number>) {
    const arrayShuffle = function (array: Array<any>) {
      for (let i = 0, length = array.length, swap = 0, temp = ""; i < length; i++) {
        swap = Math.floor(Math.random() * (i + 1));
        temp = array[swap];
        array[swap] = array[i];
        array[i] = temp;
      }
      return array;
    };
  
    const percentageChance = function (values: Array<string>, chances: Array<number>) {
      let pool: Array<number> = [];
      for (let i = 0; i < chances.length; i++) {
        for (let i2 = 0; i2 < chances[i]; i2++) {
          pool.push(i);
        }
      }
      return values[arrayShuffle(pool)[0]];
    };
  
    return percentageChance(jogadores, chances);
  };

export function chooseRandomEvents(events: string[], numberOfEvents: number): string[] {
if (numberOfEvents >= events.length) {
    return events;
}

const shuffledEvents = events.sort(() => Math.random() - 0.5);
return shuffledEvents.slice(0, numberOfEvents);
}

export async function verifyPredominant(total_habilities_1: number, total_habilities_2: number) {

};