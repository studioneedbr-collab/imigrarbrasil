<?php
// Repassa o formulário do site para a captura de leads do CRM (imigrar-agent).
//
// Existe só para guardar o token fora do navegador. A configuração fica num arquivo
// FORA da pasta pública do site, para que um erro de configuração do nginx nunca sirva
// o segredo como texto:
//
//   /home/<usuario>/htdocs/imigrar-lead-config.php      ← aqui (um nível acima)
//   /home/<usuario>/htdocs/imigrarbrasil.com/api/lead.php
//
//   <?php return [
//     'url'   => 'https://painel.imigrarbrasil.com/api/captura/site',
//     'token' => 'o mesmo valor de SITE_CAPTURE_TOKEN no imigrar-agent',
//   ];
//
// Sem esse arquivo a rota responde 503 e o site segue para o WhatsApp normalmente.

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    exit('{"ok":false,"error":"metodo"}');
}

$config = null;
// A raiz do site é o plano B: o PHP do CloudPanel pode ter open_basedir limitado a ela, e o
// vhost devolve 404 para qualquer .php que não seja /api/lead.php.
foreach ([dirname(__DIR__, 2) . '/imigrar-lead-config.php', dirname(__DIR__) . '/imigrar-lead-config.php'] as $arq) {
    if (is_readable($arq)) { $config = include $arq; break; }
}
if (!is_array($config) || empty($config['url']) || empty($config['token'])) {
    http_response_code(503);
    exit('{"ok":false,"error":"nao_configurado"}');
}

// LIMITE POR IP: 10 envios a cada 15 minutos. A rota é pública e carrega o token de
// verdade até o CRM; sem limite, um script enchia o funil de leads falsos.
$ip = $_SERVER['REMOTE_ADDR'] ?? '?';
$arqLimite = sys_get_temp_dir() . '/imigrar-lead-limite.json';
$h = @fopen($arqLimite, 'c+');
if ($h && flock($h, LOCK_EX)) {
    $todos = json_decode(stream_get_contents($h) ?: '{}', true) ?: [];
    foreach ($todos as $k => $v) { $todos[$k] = array_values(array_filter($v, fn($x) => $x > time() - 900)); if (!$todos[$k]) unset($todos[$k]); }
    $excedeu = count($todos[$ip] ?? []) >= 10;
    if (!$excedeu) $todos[$ip][] = time();
    ftruncate($h, 0); rewind($h); fwrite($h, json_encode($todos));
    flock($h, LOCK_UN); fclose($h);
    if ($excedeu) { http_response_code(429); exit('{"ok":false,"error":"muitas_tentativas"}'); }
}

$bruto = file_get_contents('php://input', false, null, 0, 20000);
$dados = json_decode($bruto ?: '', true);
if (!is_array($dados)) {
    http_response_code(400);
    exit('{"ok":false,"error":"json_invalido"}');
}

// Só os campos que a captura conhece. A validação de verdade é do lado do CRM.
$campos = ['nome', 'telefone', 'email', 'mensagem', 'origem', 'idioma', 'pagina', 'ref', 'website'];
$corpo = [];
foreach ($campos as $c) {
    if (isset($dados[$c]) && is_string($dados[$c]) && trim($dados[$c]) !== '') {
        $corpo[$c] = mb_substr(trim($dados[$c]), 0, $c === 'mensagem' ? 4000 : 300);
    }
}

$ch = curl_init($config['url']);
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => json_encode($corpo, JSON_UNESCAPED_UNICODE),
    CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Imigrar-Token: ' . $config['token']],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 7,
    CURLOPT_CONNECTTIMEOUT => 4,
]);
$resposta = curl_exec($ch);
$status = curl_getinfo($ch, CURLINFO_HTTP_CODE) ?: 502;
curl_close($ch);

// O NAVEGADOR SÓ FICA SABENDO SE DEU CERTO. Antes a resposta do CRM passava inteira, e
// com ela `lead_id` e `novo` — o que dizia a qualquer visitante se um telefone digitado
// já era caso aberto no escritório. O CRM já não manda esses campos; este filtro garante
// que nada além de ok/erro saia daqui, mesmo que um dia ele volte a mandar.
if ($status >= 200 && $status < 300) {
    http_response_code(200);
    exit('{"ok":true}');
}
http_response_code(502);
$decodificada = is_string($resposta) ? json_decode($resposta, true) : null;
$erro = is_array($decodificada) ? ($decodificada['error'] ?? null) : null;
echo json_encode(['ok' => false, 'error' => is_string($erro) ? substr(preg_replace('/[^a-z_]/', '', $erro), 0, 60) : 'crm_indisponivel']);
