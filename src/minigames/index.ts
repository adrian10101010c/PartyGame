import { MinigameRegistry } from '../core/registry';
import { createAtrapaLaFruta } from './atrapaLaFruta';
import { createCapturaDeMonedas } from './capturaDeMonedas';
import { createCarreraEnLaArena } from './carreraEnLaArena';
import { createCazaElCangrejo } from './cazaElCangrejo';
import { createCocoBomba } from './cocoBomba';
import { createColorIntrus } from './colorIntrus';
import { createConteoRapido } from './conteoRapido';
import { createCronometroCiego } from './cronometroCiego';
import { createDueloDeFlechas } from './dueloDeFlechas';
import { createEncuentraAlIntruso } from './encuentraAlIntruso';
import { createEsquivaLaOleada } from './esquivaLaOleada';
import { createFrenazoEnLaArena } from './frenazoEnLaArena';
import { createGloboAPunto } from './globoAPunto';
import { createGogogoMinigames } from './gogogoCatalog';
import { createMayorOMenor } from './mayorOMenor';
import { createMemoriaDeCasillas } from './memoriaDeCasillas';
import { createMemoramaTropical } from './memoramaTropical';
import { createAsaltoAlTren } from './mp/asaltoAlTren';
import { createBatallaDeGlobos } from './mp/batallaDeGlobos';
import { createBolaDeArena } from './mp/bolaDeArena';
import { createBombarderoTiki } from './mp/bombarderoTiki';
import { createChoqueDeCocos } from './mp/choqueDeCocos';
import { createCruceDelRio } from './mp/cruceDelRio';
import { createCuerdaDeFuego } from './mp/cuerdaDeFuego';
import { createCuidadoConElTiburon } from './mp/cuidadoConElTiburon';
import { createDefensaDelFuerte } from './mp/defensaDelFuerte';
import { createDueloDeArtilleria } from './mp/dueloDeArtilleria';
import { createDueloDeBarcos } from './mp/dueloDeBarcos';
import { createEscaladaDelVolcan } from './mp/escaladaDelVolcan';
import { createEscapaDeLosFocos } from './mp/escapaDeLosFocos';
import { createFabricaDeCocos } from './mp/fabricaDeCocos';
import { createFutbolPlaya } from './mp/futbolPlaya';
import { createIslasQueSeHunden } from './mp/islasQueSeHunden';
import { createPinballTiki } from './mp/pinballTiki';
import { createReyDeLaColina } from './mp/reyDeLaColina';
import { createSueloFragil } from './mp/sueloFragil';
import { createTotemDormilon } from './mp/totemDormilon';
import { createOrdenaNumeros } from './ordenaNumeros';
import { createParejaRelampago } from './parejaRelampago';
import { createPescaDelTesoro } from './pescaDelTesoro';
import { createPingPongDeCoco } from './pingPongDeCoco';
import { createPintaLaIsla } from './pintaLaIsla';
import { createPulsoElectrico } from './pulsoElectrico';
import { createReflejoInstantaneo } from './reflejoInstantaneo';
import { createRitmoTiki } from './ritmoTiki';
import { createRompeElCoco } from './rompeElCoco';
import { createSaltoDeOla } from './saltoDeOla';
import { createSumaExpres } from './sumaExpres';
import { createTapometro } from './tapometro';
import { createTiraYAfloja } from './tiraYAfloja';
import { createTorreDeCocos } from './torreDeCocos';

/**
 * Registro completo de Fiesta Isla:
 * - 50 minijuegos Mario Party (20 complejos en src/minigames/mp/ + 30 clásicos en pantalla)
 * - 50 retos Gogogo (vida real fuera del dispositivo, dirigidos por un Administrador)
 * Total: 100 minijuegos.
 */
export function createMinigameRegistry(): MinigameRegistry {
  const registry = new MinigameRegistry()
    // 20 Nuevos Minijuegos Complejos Mario Party (destacados primero)
    .register(createIslasQueSeHunden)
    .register(createChoqueDeCocos)
    .register(createSueloFragil)
    .register(createCuerdaDeFuego)
    .register(createDueloDeBarcos)
    .register(createBombarderoTiki)
    .register(createTotemDormilon)
    .register(createBolaDeArena)
    .register(createEscaladaDelVolcan)
    .register(createEscapaDeLosFocos)
    .register(createCruceDelRio)
    .register(createBatallaDeGlobos)
    .register(createFutbolPlaya)
    .register(createFabricaDeCocos)
    .register(createDefensaDelFuerte)
    .register(createPinballTiki)
    .register(createCuidadoConElTiburon)
    .register(createDueloDeArtilleria)
    .register(createAsaltoAlTren)
    .register(createReyDeLaColina)
    // 30 Minijuegos Mario Party anteriores (en pantalla)
    .register(createReflejoInstantaneo)
    .register(createConteoRapido)
    .register(createTapometro)
    .register(createEsquivaLaOleada)
    .register(createMemoriaDeCasillas)
    .register(createColorIntrus)
    .register(createCronometroCiego)
    .register(createMayorOMenor)
    .register(createCapturaDeMonedas)
    .register(createPulsoElectrico)
    .register(createCazaElCangrejo)
    .register(createTiraYAfloja)
    .register(createSaltoDeOla)
    .register(createTorreDeCocos)
    .register(createDueloDeFlechas)
    .register(createRompeElCoco)
    .register(createParejaRelampago)
    .register(createSumaExpres)
    .register(createGloboAPunto)
    .register(createFrenazoEnLaArena)
    .register(createOrdenaNumeros)
    .register(createEncuentraAlIntruso)
    .register(createAtrapaLaFruta)
    .register(createRitmoTiki)
    .register(createMemoramaTropical)
    .register(createPingPongDeCoco)
    .register(createPintaLaIsla)
    .register(createPescaDelTesoro)
    .register(createCarreraEnLaArena)
    .register(createCocoBomba);

  // 50 Retos Gogogo (vida real, panel de administrador)
  for (const factory of createGogogoMinigames()) {
    registry.register(factory);
  }

  return registry;
}

export const minigameRegistry = createMinigameRegistry();
