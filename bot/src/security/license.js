const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const { getHWID } = require('./hwid');

const PUBLIC_KEY_PATH = path.join(__dirname, 'public.pem');
// Procuraremos a licença na raiz do Bot (/bot/license.jwt)
const LICENSE_PATH = path.join(__dirname, '..', '..', 'license.jwt');
const SUPER_LICENSE_PATH = path.join(__dirname, '..', '..', '.super', 'license.jwt');

function verifyLicense() {
  console.log("🛡️ [Iron Shell] Iniciando verificação de segurança...");
  const hwid = getHWID();
  
  // Define qual arquivo ler (Prioridade para a Super Licença)
  let activeLicensePath = LICENSE_PATH;
  
  const isFile = (p) => fs.existsSync(p) && fs.lstatSync(p).isFile();

  if (isFile(SUPER_LICENSE_PATH)) {
      console.log("🌟 [Iron Shell] Super Licença detectada. Acesso Privilegiado Ativado.");
      activeLicensePath = SUPER_LICENSE_PATH;
  }

  if (!fs.existsSync(PUBLIC_KEY_PATH)) {
     console.error("❌ Erro Crítico: Chave de segurança (public.pem) não encontrada. O sistema não pode iniciar.");
     process.exit(1);
  }
  const publicKey = fs.readFileSync(PUBLIC_KEY_PATH, 'utf8');

  if (!fs.existsSync(activeLicensePath)) {
     console.error(`❌ Erro Crítico: Arquivo de licença ausente (Esperado em: ${activeLicensePath}).`);
     console.error(`🛠️  Envie este HWID para o administrador para gerar sua licença:\n\n--> ${hwid} <--\n`);
     process.exit(1);
  }

  const token = fs.readFileSync(activeLicensePath, 'utf8').trim();

  try {
    const decoded = jwt.verify(token, publicKey, { algorithms: ['RS256'] });

    if (decoded.hwid !== hwid) {
       console.error("❌ Erro Crítico: Violação de contrato - Esta licença foi registrada para em hardware diferente.");
       console.error(`🛠️ Seu HWID atual: ${hwid}`);
       process.exit(1);
    }

    console.log("✅ [Iron Shell] Licença verificada. Padrão íntegro.");
    return true;

  } catch (error) {
    if (error.name === 'TokenExpiredError') {
        console.error("🕒 Erro Crítico: Sua licença expirou! Renove com o administrador.");
    } else {
        console.error("❌ Erro Crítico de Validação (A licença pode estar adulterada ou corrompida):", error.message);
    }
    process.exit(1);
  }
}

module.exports = { verifyLicense, getHWID };
