// Amigo invisible en familia. Dos modos según el link:
//   ?t=<token>      cada familiar: confirma, deja su deseo y abre su sobre.
//   ?admin=<token>  el organizador: carga la familia, exclusiones y sortea.
// Todo pasa por funciones de Supabase que reciben el token (ver la migración).
(() => {
  const { supabaseUrl, supabaseKey, organizador } = window.CONFIG;
  const $ = (sel) => document.querySelector(sel);
  const contenido = $("#contenido");
  const params = new URLSearchParams(location.search);
  const base = location.origin + location.pathname;

  // ---------------------------------------------------------------- utilidades

  async function rpc(nombre, datos) {
    const r = await fetch(`${supabaseUrl}/rest/v1/rpc/${nombre}`, {
      method: "POST",
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(datos),
    });
    const cuerpo = await r.json().catch(() => null);
    if (!r.ok) throw new Error((cuerpo && cuerpo.message) || `error_${r.status}`);
    return cuerpo;
  }

  function el(tag, attrs = {}, ...hijos) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    for (const h of hijos.flat()) if (h != null && h !== false) n.append(h.nodeType ? h : String(h));
    return n;
  }

  function pintar(...nodos) {
    contenido.replaceChildren(...nodos.flat());
  }

  let avisoTimer;
  function avisar(texto) {
    const a = $("#aviso");
    a.textContent = texto;
    a.hidden = false;
    clearTimeout(avisoTimer);
    avisoTimer = setTimeout(() => (a.hidden = true), 3200);
  }

  const MENSAJES = {
    link_invalido: "Entrá de nuevo con tu código.",
    ya_sorteado: "El sorteo ya se hizo: ya no se puede cambiar la lista.",
    codigo_formato: "El código tiene que ser de 4 números.",
    codigo_usado: "Ese código no se puede usar: ya lo eligió otra persona. Probá con otro.",
    codigo_invalido: `Ese código no es de nadie. Revisalo o, si te lo olvidaste, pedile uno nuevo a ${organizador}.`,
    ya_registrado: "Ya hay alguien anotado con ese nombre. Si sos vos, entrá con tu código.",
    no_autorizado: "Este link de organizador no es válido.",
    pocos: "Hacen falta al menos tres personas confirmadas para sortear.",
    sin_solucion: "Con las exclusiones cargadas no hay forma de que a todos les toque alguien. Sacá alguna exclusión y probá de nuevo.",
    ya_visto: "Alguien ya abrió su sobre: no se puede volver a sortear sin arruinar la sorpresa.",
    falta_nombre: "Poné un nombre.",
    misma_persona: "Elegí dos personas distintas.",
  };
  function explicar(err) {
    const m = String(err.message || err);
    if (m.startsWith("sin_opcion:")) {
      return `${m.slice(11)} no tiene a nadie a quien regalarle con estas exclusiones. Revisá su hogar o sus exclusiones.`;
    }
    return MENSAJES[m] || "No se pudo conectar. Revisá la conexión y probá de nuevo.";
  }

  // ---------------------------------------------------------------- cuenta regresiva

  let fechaObjetivo = null;
  function actualizarCuenta() {
    const n = $("#cuenta");
    if (!fechaObjetivo) return;
    const falta = fechaObjetivo - Date.now();
    if (falta <= 0) {
      n.innerHTML = "<strong>¡Feliz Navidad!</strong> Llegó la hora de los regalos.";
      return;
    }
    const dias = Math.floor(falta / 864e5);
    const horas = Math.floor((falta % 864e5) / 36e5);
    const minutos = Math.floor((falta % 36e5) / 6e4);
    const partes = dias > 0
      ? [`<strong>${dias}</strong> ${dias === 1 ? "día" : "días"}`, `<strong>${horas}</strong> ${horas === 1 ? "hora" : "horas"}`]
      : [`<strong>${horas}</strong> ${horas === 1 ? "hora" : "horas"}`, `<strong>${minutos}</strong> min`];
    n.innerHTML = `Faltan ${partes.join(" y ")} para abrir los regalos`;
  }
  function ponerFecha(iso) {
    fechaObjetivo = new Date(iso).getTime();
    actualizarCuenta();
  }
  setInterval(actualizarCuenta, 30e3);

  // ---------------------------------------------------------------- sonido

  // Sonido prendido por defecto. Los navegadores no dejan sonar nada hasta el
  // primer toque, así que la música arranca con el primer toque en la página.
  const botonSonido = $("#sonido");
  let sonidoOn = localStorage.getItem("ai_sonido") !== "0";
  let ctx = null;
  let salida = null;      // volumen general (se baja a 0 al apagar)

  function audio() {
    if (ctx) return ctx;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    ctx = new Ctx();
    const filtro = ctx.createBiquadFilter();
    filtro.type = "lowpass";
    filtro.frequency.value = 3200;
    salida = ctx.createGain();
    salida.gain.value = sonidoOn ? 1 : 0;
    salida.connect(filtro).connect(ctx.destination);
    return ctx;
  }

  function reflejarSonido() {
    botonSonido.setAttribute("aria-pressed", String(sonidoOn));
    botonSonido.setAttribute("aria-label", sonidoOn ? "Sonido prendido" : "Sonido apagado");
  }
  botonSonido.addEventListener("click", () => {
    sonidoOn = !sonidoOn;
    localStorage.setItem("ai_sonido", sonidoOn ? "1" : "0");
    reflejarSonido();
    if (!audio()) return;
    ctx.resume();
    salida.gain.setTargetAtTime(sonidoOn ? 1 : 0, ctx.currentTime, 0.15);
    if (sonidoOn) musica();
  });
  reflejarSonido();

  function nota(f, t, dur, vol, armonicos) {
    for (const [mult, amp] of armonicos) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f * mult;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(amp * vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(salida);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  // Cascabeles sintetizados: unas campanitas cortas, sin archivos.
  function cascabeles(volumen = 1) {
    if (!sonidoOn || !audio()) return;
    ctx.resume();
    [1318.5, 1568, 1975.5, 2637, 1975.5, 2637].forEach((f, i) => {
      nota(f, ctx.currentTime + i * 0.09 + Math.random() * 0.02, 0.9, volumen,
           [[1, 0.22], [2.76, 0.08], [5.4, 0.03]]);
    });
  }

  // Música de fondo: "Noche de paz" (Gruber, 1818, dominio público) como cajita
  // de música, despacio y bajito, en loop. Melodía en corcheas de 6/8.
  const HZ = (n) => 440 * Math.pow(2, (n - 69) / 12);
  const [C4, D4, E4, F4, G4, A4, B4, C5, D5, E5, F5] = [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 77];
  const MELODIA = [
    [G4, 3], [A4, 1], [G4, 2], [E4, 6], [G4, 3], [A4, 1], [G4, 2], [E4, 6],
    [D5, 4], [D5, 2], [B4, 6], [C5, 4], [C5, 2], [G4, 6],
    [A4, 4], [A4, 2], [C5, 3], [B4, 1], [A4, 2], [G4, 3], [A4, 1], [G4, 2], [E4, 6],
    [A4, 4], [A4, 2], [C5, 3], [B4, 1], [A4, 2], [G4, 3], [A4, 1], [G4, 2], [E4, 6],
    [D5, 4], [D5, 2], [F5, 3], [D5, 1], [B4, 2], [C5, 6], [E5, 6],
    [C5, 3], [G4, 1], [E4, 2], [G4, 3], [F4, 1], [D4, 2], [C4, 12],
  ];
  // Un acorde por compás (fundamental, quinta, tercera), arpegiado suave.
  const C = [48, 55, 64], G = [43, 50, 59], F = [41, 48, 57];
  const ACORDES = [C, C, C, C, G, G, C, C, F, F, C, C, F, F, C, C, G, G, C, C, C, G, C, C];
  const CORCHEA = 0.3;
  let sonandoHasta = 0;
  let proximaVuelta = null;

  function musica() {
    if (!sonidoOn || !audio()) return;
    ctx.resume();
    if (ctx.currentTime < sonandoHasta - 1) {         // ya está sonando (o estaba en pausa)
      clearTimeout(proximaVuelta);
      proximaVuelta = setTimeout(musica, 2000);
      return;
    }
    const t0 = Math.max(ctx.currentTime + 0.15, sonandoHasta);
    let t = t0;
    for (const [n, d] of MELODIA) {
      nota(HZ(n), t, Math.min(2.2, d * CORCHEA + 1), 0.09, [[1, 1], [2, 0.18], [3.01, 0.05]]);
      t += d * CORCHEA;
    }
    ACORDES.forEach((acorde, compas) => {
      const tc = t0 + compas * 6 * CORCHEA;
      acorde.forEach((n, k) => nota(HZ(n), tc + k * CORCHEA, 2.4, k ? 0.035 : 0.06, [[1, 1], [2, 0.1]]));
      nota(HZ(acorde[0] + 12), tc + 3 * CORCHEA, 1.6, 0.025, [[1, 1]]);
    });
    sonandoHasta = t + 4 * CORCHEA;                  // una pausa corta y vuelve a empezar
    clearTimeout(proximaVuelta);
    proximaVuelta = setTimeout(musica, (sonandoHasta - ctx.currentTime - 1.5) * 1000);
  }

  // Primer toque en cualquier lado: arranca la música.
  // En iPhone, el sonido de la página se calla con el interruptor de silencio.
  // Pedir sesión de "reproducción" (Safari 16.4+) y, para los más viejos, hacer
  // sonar un <audio> mudo en el primer toque, que cambia el modo del teléfono.
  function destrabarIOS() {
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
    const muestras = 4410;
    const buf = new ArrayBuffer(44 + muestras * 2);
    const v = new DataView(buf);
    const txt = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    txt(0, "RIFF"); v.setUint32(4, 36 + muestras * 2, true); txt(8, "WAVEfmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true);
    v.setUint16(34, 16, true); txt(36, "data"); v.setUint32(40, muestras * 2, true);
    const mudo = new Audio(URL.createObjectURL(new Blob([buf], { type: "audio/wav" })));
    mudo.setAttribute("playsinline", "");
    mudo.loop = true;
    mudo.volume = 0.01;
    mudo.play().catch(() => {});
  }

  const arrancar = () => {
    document.removeEventListener("pointerdown", arrancar, true);
    document.removeEventListener("touchend", arrancar, true);
    document.removeEventListener("keydown", arrancar, true);
    destrabarIOS();
    if (!audio()) return;
    ctx.resume();
    if (sonidoOn) musica();
  };
  document.addEventListener("pointerdown", arrancar, true);
  document.addEventListener("touchend", arrancar, true);
  document.addEventListener("keydown", arrancar, true);
  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else if (sonidoOn) ctx.resume();
  });

  function confeti() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const capa = el("div", { class: "confeti", "aria-hidden": "true" });
    const colores = ["#A3262A", "#1F3B2D", "#B8893B", "#DCE5DA", "#C1413F", "#FFFDF8"];
    for (let i = 0; i < 34; i++) {
      const p = el("i");
      p.style.left = `${Math.random() * 100}%`;
      p.style.background = colores[i % colores.length];
      p.style.setProperty("--dx", `${(Math.random() - 0.5) * 160}px`);
      p.style.setProperty("--rot", `${Math.random() * 720 - 360}deg`);
      p.style.animationDelay = `${Math.random() * 0.5}s`;
      capa.append(p);
    }
    document.body.append(capa);
    setTimeout(() => capa.remove(), 3500);
  }

  // ---------------------------------------------------------------- familiar

  async function modoFamiliar(token) {
    let yo;
    try {
      yo = await rpc("ai_yo", { p_token: token });
    } catch (e) {
      if (String(e.message) !== "link_invalido") {
        return pintar(el("div", { class: "tarjeta" }, el("h2", {}, "Ups"), el("p", {}, explicar(e)),
          el("button", { class: "ancho", type: "button", onclick: () => modoFamiliar(token) }, "Probar de nuevo")));
      }
      localStorage.removeItem("ai_token");
      return pantallaEntrada();
    }
    localStorage.setItem("ai_token", token);
    ponerFecha(yo.fecha);
    const primerNombre = yo.nombre.split(" ")[0];
    const saludo = el("div", {},
      el("p", { class: "saludo" }, `Hola, ${primerNombre}`),
      el("p", { style: "text-align:center;margin:0" },
        el("button", {
          class: "texto-boton", type: "button",
          onclick: () => { localStorage.removeItem("ai_token"); pantallaEntrada(); },
        }, `No soy ${primerNombre}`)));

    if (yo.estado === "sorteado") {
      if (!yo.participa) {
        return pintar(saludo, el("div", { class: "tarjeta" },
          el("h2", {}, "El sorteo ya se hizo"),
          el("p", {}, "Esta vez no estás en la ronda. ¡Que tengas muy felices fiestas!")));
      }
      return pintar(saludo, tarjetaSobre(token, primerNombre), tarjetaDeseo(token, yo, true));
    }

    // Antes del sorteo: confirmar y dejar el deseo.
    const confirmados = el("p", { class: "suave chico" },
      `${yo.confirmados} de ${yo.invitados} ya confirmaron.`);
    let estado;
    if (yo.juega === true) {
      estado = el("div", { class: "tarjeta" },
        el("span", { class: "estado-pill" }, "Estás adentro"),
        el("h2", { style: "margin-top:.6rem" }, "¡Qué bueno que jugás!"),
        el("p", {}, `Cuando estén todos, ${organizador} hace el sorteo. Volvé a entrar a esta página con tu código y vas a encontrar tu sobre acá.`),
        confirmados,
        el("button", { class: "texto-boton", type: "button", onclick: () => confirmar(token, false, yo.deseo) },
          "Al final no puedo jugar"));
    } else {
      estado = el("div", { class: "tarjeta" },
        yo.juega === false ? el("span", { class: "estado-pill no" }, "Esta vez no jugás") : null,
        el("h2", { style: yo.juega === false ? "margin-top:.6rem" : null }, "¿Jugás este año?"),
        el("p", {}, "Confirmá y, cuando estemos todos, se sortea. A cada uno le toca alguien en secreto."),
        confirmados,
        el("div", { class: "fila", style: "margin-top:1rem" },
          el("button", { class: "primario", type: "button", onclick: () => confirmar(token, true, yo.deseo) }, "Sí, me sumo"),
          yo.juega === false ? null :
            el("button", { type: "button", onclick: () => confirmar(token, false, yo.deseo) }, "Esta vez no")));
    }
    pintar(saludo, estado, yo.juega === true ? tarjetaDeseo(token, yo, false) : null);
  }

  async function confirmar(token, juega, deseo) {
    try {
      await rpc("ai_confirmar", { p_token: token, p_juega: juega, p_deseo: deseo || "" });
      if (juega) { cascabeles(0.6); avisar("¡Listo! Ya estás en la lista."); }
      else avisar("Anotado. ¡Gracias por avisar!");
      modoFamiliar(token);
    } catch (e) {
      avisar(explicar(e));
    }
  }

  function tarjetaDeseo(token, yo, despues) {
    const area = el("textarea", {
      id: "deseo", maxlength: "500",
      placeholder: "Un libro de cocina, medias de colores, algo para el jardín… o lo que necesites",
    });
    area.value = yo.deseo || "";
    return el("div", { class: "tarjeta" },
      el("h3", {}, "Tu carta a Papá Noel"),
      el("p", { class: "suave chico" }, despues
        ? "Quien te tiene que regalar ve lo que escribas acá. Podés cambiarlo cuando quieras."
        : "Opcional. Lo va a ver solo quien te toque en el sorteo."),
      el("label", { for: "deseo" }, "Qué te gustaría o qué necesitás"),
      area,
      el("button", {
        class: "primario ancho", type: "button", style: "margin-top:.8rem",
        onclick: async (ev) => {
          ev.currentTarget.disabled = true;
          try {
            await rpc("ai_confirmar", { p_token: token, p_juega: yo.juega, p_deseo: area.value.trim() });
            yo.deseo = area.value.trim();
            avisar("Guardado. Tu carta ya está en camino.");
          } catch (e) { avisar(explicar(e)); }
          ev.currentTarget.disabled = false;
        },
      }, "Guardar mi carta"));
  }

  function tarjetaSobre(token, primerNombre) {
    const yaAbierto = localStorage.getItem(`ai_abierto_${token}`) === "1";
    const nombre = el("p", { class: "nombre" }, "…");
    const deseoBloque = el("div", { class: "deseo-amigo" });
    const carta = el("div", { class: "carta" },
      el("p", { class: "chiquito" }, yaAbierto ? "Recordá: le regalás a" : "Te tocó regalarle a"),
      nombre,
      el("p", { class: "chiquito" }, "¡Shh, que no se entere!"));
    const sello = el("button", { class: "sello", type: "button", "aria-label": "Abrir el sobre" }, "F");
    const sobre = el("div", { class: "sobre" },
      el("div", { class: "solapa" }), carta, el("div", { class: "frente" }), sello);
    const pista = el("p", { class: "pista" }, `${primerNombre}, tocá el sello para abrir tu sobre`);
    const tarjeta = el("div", { class: "tarjeta" },
      el("div", { class: "escena" }, sobre), pista, deseoBloque);

    async function abrir(animado) {
      sello.disabled = true;
      let amigo;
      try {
        amigo = await rpc("ai_mi_amigo", { p_token: token });
      } catch (e) {
        sello.disabled = false;
        return avisar(explicar(e));
      }
      nombre.textContent = amigo.nombre;
      deseoBloque.replaceChildren(
        el("hr", { class: "filete" }),
        el("h3", {}, `Lo que le gustaría a ${amigo.nombre.split(" ")[0]}`),
        amigo.deseo
          ? el("blockquote", {}, amigo.deseo)
          : el("p", { class: "suave" }, "Todavía no escribió nada. Volvé a mirar en unos días: si lo carga, aparece acá."),
        el("p", { class: "suave chico", style: "margin-top:1rem" },
          "Guardá el secreto mejor que la receta del vitel toné."));
      sobre.classList.add("abierto");
      pista.textContent = yaAbierto || !animado ? "Tu secreto está a salvo acá." : "¡Ahí está!";
      if (animado) {
        localStorage.setItem(`ai_abierto_${token}`, "1");
        setTimeout(() => { cascabeles(); confeti(); }, 650);
      }
    }
    sello.addEventListener("click", () => abrir(true));
    if (yaAbierto) {
      sobre.classList.add("sin-animacion");
      abrir(false);
    }
    return tarjeta;
  }

  // ---------------------------------------------------------------- entrar o anotarse

  function campoCodigo(id) {
    return el("input", {
      id, type: "password", inputmode: "numeric", pattern: "[0-9]*", maxlength: "4",
      autocomplete: "off", placeholder: "• • • •", class: "codigo",
    });
  }

  function pantallaEntrada() {
    const codigo = campoCodigo("codigo");
    const entrar = async () => {
      if (!/^\d{4}$/.test(codigo.value)) return avisar(MENSAJES.codigo_formato);
      try {
        const r = await rpc("ai_entrar", { p_codigo: codigo.value });
        localStorage.setItem("ai_token", r.token);
        $("#aviso").hidden = true;
        modoFamiliar(r.token);
      } catch (e) { avisar(explicar(e)); codigo.select(); }
    };
    codigo.addEventListener("keydown", (e) => { if (e.key === "Enter") entrar(); });

    pintar(
      el("div", { class: "tarjeta" },
        el("h2", {}, "Ingresar"),
        el("label", { for: "codigo" }, "Tu código de 4 números"), codigo,
        el("button", { class: "primario ancho", type: "button", style: "margin-top:.8rem", onclick: entrar }, "Entrar"),
        el("hr", { class: "filete" }),
        el("p", { class: "suave", style: "text-align:center;margin:0 0 .6rem" }, "¿Es tu primera vez?"),
        el("button", { class: "ancho", type: "button", onclick: pantallaAnotarse }, "Anotarme")));
  }

  function pantallaAnotarse() {
    const nombre = el("input", { id: "regNombre", autocomplete: "given-name" });
    const apellido = el("input", { id: "regApellido", autocomplete: "family-name" });
    const nuevo = campoCodigo("regCodigo");
    nuevo.type = "text";
    const anotarme = async (ev) => {
      if (!nombre.value.trim() || !apellido.value.trim()) return avisar("Completá tu nombre y tu apellido.");
      if (!/^\d{4}$/.test(nuevo.value)) return avisar(MENSAJES.codigo_formato);
      const b = ev.currentTarget;
      b.disabled = true;
      try {
        const r = await rpc("ai_registrarse", {
          p_nombre: nombre.value, p_apellido: apellido.value, p_codigo: nuevo.value,
        });
        localStorage.setItem("ai_token", r.token);
        cascabeles(0.6);
        avisar(`¡Listo! Tu código es ${nuevo.value}. No te lo olvides.`);
        modoFamiliar(r.token);
      } catch (e) {
        avisar(explicar(e));
        b.disabled = false;
      }
    };

    pintar(
      el("div", { class: "tarjeta" },
        el("h2", {}, "Anotate para jugar"),
        el("label", { for: "regNombre" }, "Nombre"), nombre,
        el("label", { for: "regApellido" }, "Apellido"), apellido,
        el("label", { for: "regCodigo" }, "Elegí tu código de 4 números"), nuevo,
        el("p", { class: "suave chico" },
          "Elegí uno que no te vayas a olvidar: va a ser tu código de acceso siempre. " +
          "Con él vas a entrar a ver a quién le regalás."),
        el("button", { class: "primario ancho", type: "button", style: "margin-top:.6rem", onclick: anotarme }, "Anotarme"),
        el("button", { class: "texto-boton ancho", type: "button", onclick: pantallaEntrada }, "Ya me anoté, quiero ingresar")));
    nombre.focus();
  }

  // ---------------------------------------------------------------- organizador

  let adm = null;   // último estado que devolvió el servidor
  let confirmarSorteo = false;

  async function modoAdmin(token) {
    try {
      adm = await rpc("ai_admin_estado", { p_admin: token });
    } catch (e) {
      return pintar(el("div", { class: "tarjeta" }, el("h2", {}, "Ups"), el("p", {}, explicar(e))));
    }
    pintarAdmin(token);
  }

  async function accion(token, nombre, datos, ok) {
    try {
      adm = await rpc(nombre, { p_admin: token, ...datos });
      if (ok) avisar(ok);
      pintarAdmin(token);
      return true;
    } catch (e) {
      avisar(explicar(e));
      return false;
    }
  }

  function waInvitacion() {
    const texto = "¡Este año hacemos el amigo invisible en familia! Entren a este link, anótense con su nombre " +
      "y elijan un código de 4 números (no se lo olviden: con ese código van a ver a quién le regalan):\n" + base;
    return `https://wa.me/?text=${encodeURIComponent(texto)}`;
  }
  function waGrupo() {
    const texto = "¡Ya está hecho el sorteo del amigo invisible! Entren al link con su código y toquen el sello del sobre " +
      "para ver a quién le regalan. Shh, que no se entere nadie.\n" + base;
    return `https://wa.me/?text=${encodeURIComponent(texto)}`;
  }

  function pintarAdmin(token) {
    const { sorteo, personas, exclusiones } = adm;
    ponerFecha(sorteo.fecha);
    const sorteado = sorteo.estado === "sorteado";
    const confirmados = personas.filter((p) => p.juega === true).length;
    const vistos = personas.filter((p) => p.visto).length;
    const porId = Object.fromEntries(personas.map((p) => [p.id, p]));

    const resumen = el("div", { class: "contadores" },
      el("div", { class: "contador" }, el("b", {}, personas.length), el("span", {}, "en la lista")),
      el("div", { class: "contador" }, el("b", {}, confirmados), el("span", {}, "juegan")),
      el("div", { class: "contador" }, el("b", {}, vistos), el("span", {}, "abrieron su sobre")));

    // Familia agrupada por hogar.
    const grupos = new Map();
    for (const p of personas) {
      const h = p.hogar || "Sin hogar";
      if (!grupos.has(h)) grupos.set(h, []);
      grupos.get(h).push(p);
    }
    const hogares = [...new Set(personas.map((p) => p.hogar).filter(Boolean))];
    const listaHogares = el("datalist", { id: "hogares" }, hogares.map((h) => el("option", { value: h })));

    const familia = el("div", { class: "tarjeta" },
      el("h2", {}, "La familia"),
      el("p", { class: "suave chico" },
        "Los del mismo hogar no se tocan entre sí. Cuando alguien se anota con un nombre que ya está acá, se queda con ese lugar y su hogar."),
      [...grupos].map(([h, lista]) => el("div", { class: "hogar" },
        el("p", { class: "hogar-nombre" }, h),
        lista.map((p) => filaPersona(token, p, sorteado)))),
      el("hr", { class: "filete" }),
      formPersona(token, listaHogares));

    // Exclusiones sueltas.
    const opciones = () => [el("option", { value: "" }, "Elegí…"),
      ...personas.map((p) => el("option", { value: p.id }, p.nombre))];
    const selA = el("select", { id: "exA", "aria-label": "Primera persona" }, opciones());
    const selB = el("select", { id: "exB", "aria-label": "Segunda persona" }, opciones());
    const excl = el("div", { class: "tarjeta" },
      el("h3", {}, "Otras exclusiones"),
      el("p", { class: "suave chico" }, "Para dos personas de hogares distintos que no se pueden tocar entre sí."),
      exclusiones.length
        ? exclusiones.map((x) => el("div", { class: "exclusion" },
            el("span", {}, `${porId[x.a]?.nombre} ↔ ${porId[x.b]?.nombre}`),
            sorteado ? null : el("button", {
              class: "texto-boton", type: "button",
              onclick: () => accion(token, "ai_admin_exclusion", { p_x: x.a, p_y: x.b, p_agregar: false }, "Exclusión quitada"),
            }, "Quitar")))
        : el("p", { class: "suave" }, "Ninguna por ahora."),
      sorteado ? null : el("div", {},
        el("label", { for: "exA" }, "No se tocan"), selA,
        el("label", { for: "exB" }, "con"), selB,
        el("button", {
          class: "ancho", type: "button", style: "margin-top:.8rem",
          onclick: () => {
            if (!selA.value || !selB.value) return avisar("Elegí las dos personas.");
            accion(token, "ai_admin_exclusion", { p_x: selA.value, p_y: selB.value, p_agregar: true }, "Exclusión agregada");
          },
        }, "Agregar exclusión")));

    // El sorteo.
    let bloqueSorteo;
    if (!sorteado) {
      const pendientes = personas.filter((p) => !p.anotado).length;
      bloqueSorteo = el("div", { class: "tarjeta" },
        el("h2", {}, "El sorteo"),
        el("p", {}, `Juegan ${confirmados}.` + (pendientes ? ` ${pendientes} de la lista todavía no se anotaron.` : " Ya se anotaron todos.")),
        el("p", { class: "suave chico" },
          "Al sortear se cierra la lista. El resultado no se muestra acá: cada uno ve solo el suyo."),
        el("button", {
          class: confirmarSorteo ? "lacre ancho" : "primario ancho", type: "button", style: "margin-top:.6rem",
          onclick: async () => {
            if (!confirmarSorteo) { confirmarSorteo = true; return pintarAdmin(token); }
            confirmarSorteo = false;
            const ok = await accion(token, "ai_admin_sortear", {}, "¡Sorteo hecho!");
            if (ok) { cascabeles(); confeti(); } else pintarAdmin(token);
          },
        }, confirmarSorteo ? `Sí, sortear entre ${confirmados}` : "Hacer el sorteo"),
        confirmarSorteo ? el("button", {
          class: "texto-boton ancho", type: "button",
          onclick: () => { confirmarSorteo = false; pintarAdmin(token); },
        }, "Mejor después") : null);
    } else {
      bloqueSorteo = el("div", { class: "tarjeta" },
        el("span", { class: "estado-pill" }, "Sorteo hecho"),
        el("h2", { style: "margin-top:.6rem" }, "¡Listo el sorteo!"),
        el("p", {}, `Juegan ${confirmados}. ${vistos} ya abrieron su sobre.`),
        el("a", { class: "boton wa ancho", href: waGrupo(), target: "_blank", rel: "noopener" }, "Avisar al grupo por WhatsApp"),
        vistos === 0 ? el("button", {
          class: "texto-boton ancho", type: "button",
          onclick: () => accion(token, "ai_admin_reabrir", {}, "Sorteo deshecho: la lista está abierta de nuevo"),
        }, "Deshacer el sorteo (nadie abrió su sobre todavía)") : null);
    }

    // Fecha del intercambio.
    const fechaLocal = new Date(sorteo.fecha);
    const pad = (n) => String(n).padStart(2, "0");
    const valor = `${fechaLocal.getFullYear()}-${pad(fechaLocal.getMonth() + 1)}-${pad(fechaLocal.getDate())}T${pad(fechaLocal.getHours())}:${pad(fechaLocal.getMinutes())}`;
    const inputFecha = el("input", { type: "datetime-local", id: "fecha", value: valor });
    const fecha = el("div", { class: "tarjeta" },
      el("h3", {}, "Cuándo se abren los regalos"),
      el("label", { for: "fecha" }, "Fecha y hora (para la cuenta regresiva)"),
      inputFecha,
      el("button", {
        class: "ancho", type: "button", style: "margin-top:.8rem",
        onclick: () => accion(token, "ai_admin_fecha", { p_fecha: new Date(inputFecha.value).toISOString() }, "Fecha guardada"),
      }, "Guardar fecha"));

    const invitacion = sorteado ? null : el("div", { class: "tarjeta" },
      el("h3", {}, "Link para la familia"),
      el("p", { class: "suave chico" }, "Es el mismo para todos. Cada uno se anota y elige su código."),
      el("p", { style: "overflow-wrap:anywhere" }, base),
      el("div", { class: "fila", style: "margin-top:.6rem" },
        el("a", { class: "boton wa", href: waInvitacion(), target: "_blank", rel: "noopener" }, "Mandar por WhatsApp"),
        el("button", {
          type: "button",
          onclick: async () => {
            try { await navigator.clipboard.writeText(base); avisar("Link copiado"); }
            catch { prompt("Copiá el link:", base); }
          },
        }, "Copiar link")));

    pintar(el("p", { class: "saludo" }, "Panel del organizador"), resumen, invitacion, bloqueSorteo, familia, excl, fecha);
  }

  function filaPersona(token, p, sorteado) {
    let pill;
    if (!p.anotado) pill = el("span", { class: "estado-pill pend" }, "Falta anotarse");
    else if (p.juega === true) pill = el("span", { class: "estado-pill" }, p.visto ? "Abrió su sobre" : "Juega");
    else if (p.juega === false) pill = el("span", { class: "estado-pill no" }, "No juega");
    else pill = el("span", { class: "estado-pill pend" }, "Sin responder");
    return el("div", { class: "persona" },
      el("div", { class: "persona-cabeza" },
        el("span", {},
          el("span", { class: "persona-nombre" }, p.nombre),
          p.deseo ? el("span", { class: "suave chico" }, " · escribió su carta") : null),
        pill),
      el("div", { class: "persona-acciones" },
        el("button", {
          type: "button",
          onclick: () => editarPersona(token, p),
        }, "Editar")));
  }

  function editarPersona(token, p) {
    const nombre = el("input", { id: "edNombre", value: p.nombre, autocomplete: "off" });
    const hogar = el("input", { id: "edHogar", value: p.hogar || "", list: "hogares", autocomplete: "off" });
    const hogares = [...new Set(adm.personas.map((x) => x.hogar).filter(Boolean))];
    const codigo = campoCodigo("edCodigo");
    codigo.type = "text";
    pintar(el("div", { class: "tarjeta" },
      el("h2", {}, `Editar a ${p.nombre}`),
      el("datalist", { id: "hogares" }, hogares.map((h) => el("option", { value: h }))),
      el("label", { for: "edNombre" }, "Nombre"), nombre,
      el("label", { for: "edHogar" }, "Hogar"), hogar,
      el("div", { class: "fila", style: "margin-top:1rem" },
        el("button", {
          class: "primario", type: "button",
          onclick: () => accion(token, "ai_admin_guardar_persona", { p_id: p.id, p_nombre: nombre.value, p_hogar: hogar.value }, "Guardado"),
        }, "Guardar"),
        el("button", { type: "button", onclick: () => pintarAdmin(token) }, "Volver")),
      el("hr", { class: "filete" }),
      el("h3", {}, "Código"),
      el("p", { class: "suave chico" }, p.anotado
        ? "Ya se anotó. Si se olvidó el código, ponele uno nuevo y avisale."
        : "Todavía no se anotó. Si preferís, le podés poner un código vos y pasárselo."),
      el("label", { for: "edCodigo" }, "Código nuevo de 4 números"), codigo,
      el("button", {
        class: "ancho", type: "button", style: "margin-top:.8rem",
        onclick: () => {
          if (!/^\d{4}$/.test(codigo.value)) return avisar(MENSAJES.codigo_formato);
          accion(token, "ai_admin_codigo", { p_id: p.id, p_codigo: codigo.value }, `Código de ${p.nombre} cambiado`);
        },
      }, "Guardar código"),
      el("hr", { class: "filete" }),
      el("button", {
        class: "peligro ancho", type: "button",
        onclick: (ev) => {
          const b = ev.currentTarget;
          if (b.dataset.seguro) {
            accion(token, "ai_admin_borrar_persona", { p_id: p.id }, `${p.nombre} salió de la lista`);
          } else {
            b.dataset.seguro = "1";
            b.textContent = `Sí, sacar a ${p.nombre}`;
          }
        },
      }, "Sacar de la lista")));
    nombre.focus();
  }

  function formPersona(token, listaHogares) {
    const nombre = el("input", { id: "nuevoNombre", placeholder: "Tía Marta", autocomplete: "off" });
    const hogar = el("input", { id: "nuevoHogar", placeholder: "Los García", list: "hogares", autocomplete: "off" });
    const agregar = async () => {
      const ok = await accion(token, "ai_admin_guardar_persona",
        { p_id: null, p_nombre: nombre.value, p_hogar: hogar.value }, `${nombre.value.trim()} sumado a la lista`);
      if (ok) $("#nuevoNombre")?.focus();
    };
    nombre.addEventListener("keydown", (e) => { if (e.key === "Enter") agregar(); });
    hogar.addEventListener("keydown", (e) => { if (e.key === "Enter") agregar(); });
    return el("div", {},
      el("h3", {}, "Sumar a alguien"),
      listaHogares,
      el("label", { for: "nuevoNombre" }, "Nombre"), nombre,
      el("label", { for: "nuevoHogar" }, "Hogar (pareja o familia que vive junta)"), hogar,
      el("button", { class: "primario ancho", type: "button", style: "margin-top:.8rem", onclick: agregar }, "Sumar a la lista"));
  }

  // ---------------------------------------------------------------- arranque

  ponerFecha("2026-12-25T00:00:00-03:00");   // la real llega del servidor al entrar
  const admin = params.get("admin");
  const token = params.get("t") || localStorage.getItem("ai_token");
  if (admin) {
    document.title = "Panel · Amigo invisible";
    modoAdmin(admin);
  } else if (token) {
    if (params.get("t")) history.replaceState(null, "", `${base}?t=${encodeURIComponent(token)}`);
    modoFamiliar(token);
  } else {
    pantallaEntrada();
  }
})();
