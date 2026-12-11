import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { UsuarioModel } from '../src/models/Usuario.js';
import { ensureFirebaseUser } from '../src/services/usuario.service.js';

// Alta en lote de usuarios del panel. Uso: tsx scripts/crearUsuariosLote.ts [--aplicar]
// Sin --aplicar sólo informa qué haría. Nunca pisa a un usuario que ya existe (ni en Mongo ni cambia su rol).
type Role = 'tecnico' | 'coordinacion';
const USUARIOS: { nombre: string; email: string; role: Role }[] = [
  { nombre: 'Carlos Damian Moran', email: 'Morancarlos2710@gmail.com', role: 'tecnico' },
  { nombre: 'Alex Lima', email: 'Exexeelima@gmail.com', role: 'tecnico' },
  { nombre: 'Gustavo Flores', email: 'gustavo.flores88@gmail.com', role: 'tecnico' },
  { nombre: 'Gabriel Scaloni', email: 'gabi_ciber@hotmail.com', role: 'tecnico' },
  { nombre: 'Cristian Scaloni', email: 'Scaloni_cristian@hotmail.com', role: 'tecnico' },
  { nombre: 'Mariano Ponce', email: 'marianoponce1913@gmail.com', role: 'tecnico' },
  { nombre: 'Alejandro Picón', email: 'leonelpicon67@gmail.com', role: 'tecnico' },
  { nombre: 'Lucas Bustos', email: 'megatec.avl@gmail.com', role: 'tecnico' },
  { nombre: 'Juan Manuel Madrid', email: 'juaanmmg23@gmail.com', role: 'tecnico' },
  { nombre: 'Javier Cabrera', email: 'jcabrera415@gmail.com', role: 'tecnico' },
  { nombre: 'Pablo Vega', email: 'pabloavega2602@gmail.com', role: 'coordinacion' },
];

async function main() {
  const aplicar = process.argv.includes('--aplicar');
  await connectDB();
  for (const u of USUARIOS) {
    const email = u.email.toLowerCase().trim();
    const existe = await UsuarioModel.findOne({ email }).lean();
    if (existe) {
      console.log(`EXISTE   ${email} (role=${existe.role}, activo=${existe.activo}) — no se toca`);
      continue;
    }
    if (!aplicar) {
      console.log(`CREARÍA  ${email} → ${u.nombre} (${u.role})`);
      continue;
    }
    const { uid, tempPassword } = await ensureFirebaseUser(email);
    await UsuarioModel.create({ email, nombre: u.nombre, role: u.role, activo: true, firebaseUid: uid });
    console.log(`CREADO   ${email} | ${u.nombre} | ${u.role} | ${tempPassword ? `clave temporal: ${tempPassword}` : 'cuenta Firebase ya existía (sin clave nueva)'}`);
  }
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
