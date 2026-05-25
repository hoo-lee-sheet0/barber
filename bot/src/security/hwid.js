const fs = require('fs');
const crypto = require('crypto');
const os = require('os');

function getHWID() {
  try {
    // 1. Lendo o machine-id igual ao instalador para garantir paridade total
    let id = '';
    try {
      if (fs.existsSync('/etc/machine-id')) {
        id = fs.readFileSync('/etc/machine-id', 'utf8').trim();
      } else {
        // Fallback para node-machine-id se o arquivo não existir (raro no Linux)
        try {
          const { machineIdSync } = require('node-machine-id');
          id = machineIdSync();
        } catch (e) {
          id = 'sem-id';
        }
      }
    } catch (e) {
      id = 'sem-id';
    }

    // 2. Dados do processador/os (Mesma lógica do install.sh)
    const arch = os.arch();
    const platform = os.platform();

    // Concatena tudo
    const rawId = `${id}-${arch}-${platform}`;
    
    // 3. Retorna um Hash Limpo e Padronizado
    return crypto.createHash('sha256').update(rawId).digest('hex');
  } catch (err) {
    console.error("❌ Erro Crítico ao gerar HWID (Identificação de Hardware):", err);
    process.exit(1);
  }
}

// Execução direta para facilitar a coleta do ID via linha de comando
if (require.main === module) {
  console.log(getHWID());
}

module.exports = { getHWID };
