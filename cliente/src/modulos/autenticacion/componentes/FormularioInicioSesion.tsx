import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Message } from 'primereact/message';
import { useSesion } from '@/compartido/sesion/ContextoSesion';
import { ErrorCredenciales } from '@/compartido/sesion/tipos';
import { InputText } from 'primereact/inputtext';
import { Password } from 'primereact/password';
import { Button } from 'primereact/button';
import { Dialog } from 'primereact/dialog';
import { BotonGoogle, ID_CLIENTE_GOOGLE } from './BotonGoogle';
import { leerMotivoSalida, olvidarMotivoSalida } from '@/compartido/sesion/almacenSesion';
import { Checkbox } from 'primereact/checkbox';
import { contrasenaGuardada, leerUsuarioRecordado, olvidarCredenciales, recordarCredenciales } from '../infraestructura/credencialesRecordadas';

/** WhatsApp del área de Sistemas (en cliente/.env.local, no se sube al repositorio). */
const WHATSAPP_SISTEMAS = import.meta.env.VITE_WHATSAPP_SISTEMAS || '+51 900 000 000';
const enlaceWhatsapp = (usuario: string) =>
  `https://wa.me/${WHATSAPP_SISTEMAS.replace(/\D/g, '')}?text=${encodeURIComponent(
    `Hola, olvidé mi contraseña de Gestión Documental RR. HH.${usuario.trim() ? ` Mi usuario es: ${usuario.trim()}.` : ''}`,
  )}`;

interface ErroresFormulario {
  usuario?: string;
  clave?: string;
}

function validar(usuario: string, clave: string): ErroresFormulario {
  const errores: ErroresFormulario = {};
  if (!usuario.trim()) errores.usuario = 'Ingresa tu usuario o correo.';
  if (!clave) errores.clave = 'Ingresa tu contraseña.';
  return errores;
}

export function FormularioInicioSesion() {
  const navegar = useNavigate();
  const ubicacion = useLocation();
  const { iniciarSesion, iniciarSesionGoogle } = useSesion();
  const [enviando, setEnviando] = useState(false);
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [usuario, setUsuario] = useState(() => leerUsuarioRecordado());
  const [clave, setClave] = useState('');
  // «Recordarme» solo recuerda usuario y contraseña; la sesión igual dura hasta cerrar el navegador.
  const [recordar, setRecordar] = useState(() => !!leerUsuarioRecordado());
  // Con usuario recordado, se pide al navegador la contraseña que guardó.
  useEffect(() => {
    const recordado = leerUsuarioRecordado();
    if (recordado) void contrasenaGuardada(recordado).then((c) => c && setClave((actual) => actual || c));
  }, []);
  // Si se cerró por inactividad, se explica una vez.
  const [motivoSalida] = useState(() => leerMotivoSalida());
  useEffect(() => olvidarMotivoSalida(), []);
  const [errores, setErrores] = useState<ErroresFormulario>({});
  const [olvido, setOlvido] = useState(false);
  // VITE_INGRESO_SOLO_GOOGLE=1: se muestra solo Google; usuario y contraseña quedan para administración.
  const soloGoogle = import.meta.env.VITE_INGRESO_SOLO_GOOGLE === '1' && !!ID_CLIENTE_GOOGLE;
  const [verClave, setVerClave] = useState(false);

  const ingresarConGoogle = async (credencial: string) => {
    setErrorGeneral(null);
    setEnviando(true);
    try {
      await iniciarSesionGoogle(credencial);
      const destino = (ubicacion.state as { desde?: string } | null)?.desde ?? '/inicio';
      navegar(destino, { replace: true });
    } catch (error) {
      setErrorGeneral((error as Error).message || 'No se pudo ingresar con Google.');
      setEnviando(false);
    }
  };

  const alEnviar = async (evento: FormEvent) => {
    evento.preventDefault();
    const nuevosErrores = validar(usuario, clave);
    setErrores(nuevosErrores);
    setErrorGeneral(null);
    if (Object.keys(nuevosErrores).length > 0) return;

    setEnviando(true);
    try {
      await iniciarSesion({ usuario, clave }, false);
      if (recordar) recordarCredenciales(usuario.trim(), clave);
      else olvidarCredenciales();
      const destino = (ubicacion.state as { desde?: string } | null)?.desde ?? '/inicio';
      navegar(destino, { replace: true });
    } catch (error) {
      setErrorGeneral(
        error instanceof ErrorCredenciales || (error instanceof Error && error.message)
          ? error.message
          : 'No se pudo iniciar sesión. Inténtalo de nuevo.',
      );
      setEnviando(false);
    }
  };

  return (
    <form className="formulario-inicio-sesion" onSubmit={alEnviar} noValidate>
      {motivoSalida === 'inactividad' && !errorGeneral && (
        <Message
          severity="info"
          text="Tu sesión se cerró por inactividad. Inicia sesión de nuevo con Google o con tu usuario y contraseña."
          className="formulario-inicio-sesion__alerta"
        />
      )}
      {errorGeneral && (
        <Message severity="error" text={errorGeneral} className="formulario-inicio-sesion__alerta" />
      )}

      {soloGoogle && !verClave ? (
        <>
          {/* Ingreso con Google: el colaborador usa la cuenta registrada en su ficha. */}
          <BotonGoogle alIngresar={ingresarConGoogle} alFallar={setErrorGeneral} />
          <button type="button" className="enlace-secundario formulario-inicio-sesion__admin" onClick={() => setVerClave(true)}>
            Ingreso de administración (usuario y contraseña)
          </button>
        </>
      ) : (
        <>
          <div className="campo">
            <label htmlFor="usuario">Usuario o correo</label>
            <InputText
              id="usuario"
              autoComplete="username"
              value={usuario}
              onChange={(e) => setUsuario(e.target.value)}
              invalid={!!errores.usuario}
              aria-describedby={errores.usuario ? 'error-usuario' : undefined}
            />
            {errores.usuario && <small id="error-usuario" className="campo__error">{errores.usuario}</small>}
          </div>

          <div className="campo">
            <label htmlFor="clave">Contraseña</label>
            <Password
              inputId="clave"
              value={clave}
              onChange={(e) => setClave(e.target.value)}
              feedback={false}
              toggleMask
              autoComplete="current-password"
              invalid={!!errores.clave}
              aria-describedby={errores.clave ? 'error-clave' : undefined}
            />
            {errores.clave && <small id="error-clave" className="campo__error">{errores.clave}</small>}
          </div>

          <div className="formulario-inicio-sesion__opciones">
            <label className="opcion-recordar">
              <Checkbox inputId="recordar" checked={recordar} onChange={(e) => setRecordar(!!e.checked)} />
              <span>Recordarme</span>
            </label>
            <a
              href="#"
              className="enlace-secundario"
              onClick={(e) => {
                e.preventDefault();
                setOlvido(true);
              }}
            >
              ¿Olvidaste tu contraseña?
            </a>
          </div>

          <Button
            type="submit"
            label={enviando ? 'Validando…' : 'Iniciar sesión'}
            loading={enviando}
            className="boton-principal"
          />
        </>
      )}

      {ID_CLIENTE_GOOGLE && !soloGoogle && (
        <>
          <div className="formulario-inicio-sesion__separador" role="separator">
            <span>o</span>
          </div>
          {/* Colaboradores: entran con la cuenta de Google registrada en su ficha. */}
          <BotonGoogle alIngresar={ingresarConGoogle} alFallar={setErrorGeneral} />
        </>
      )}

      <p className="formulario-inicio-sesion__ayuda">
        ¿No tienes acceso? Contacta con el área de Sistemas.
      </p>

      <Dialog
        visible={olvido}
        onHide={() => setOlvido(false)}
        header="¿Olvidaste tu contraseña?"
        className="ventana-olvido"
        style={{ width: '420px' }}
        breakpoints={{ '480px': '94vw' }}
        draggable={false}
      >
        <div className="olvido">
          <span className="olvido__icono" aria-hidden="true">
            <i className="pi pi-whatsapp" />
          </span>
          <p>Para recuperar tu contraseña, comunícate con el área de Sistemas por WhatsApp:</p>
          <strong className="olvido__numero">{WHATSAPP_SISTEMAS}</strong>
          <a className="olvido__boton" href={enlaceWhatsapp(usuario)} target="_blank" rel="noopener noreferrer">
            <i className="pi pi-whatsapp" aria-hidden="true" /> Escribir por WhatsApp
          </a>
          <small>Ten a la mano tu usuario o tu DNI para que te ayuden más rápido.</small>
        </div>
      </Dialog>
    </form>
  );
}
